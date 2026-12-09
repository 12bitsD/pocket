import { zoomBoardView } from '../domain/whiteboard-ops.js';
import {
  clientToSvgFocus,
  createNodeDrag,
  paintNodeDelta,
  pinchSnapshot,
  readViewBox,
  restoreNodeDrag,
  svgMetrics,
  writeViewBox
} from './whiteboard-geometry.js';

const DRAG_SLOP_PX = 3;
const IS_DRAGGING = 'is-dragging';
const IS_PANNING = 'is-panning';

export class BoardGestureController {
  constructor(hooks) {
    this.hooks = hooks;
    this.active = null;
    this.pinch = null;
    this.pointers = new Map();
    this.rafId = 0;
  }

  schedule() {
    if (!this.rafId) {
      this.rafId = globalThis.requestAnimationFrame(() => this.flush());
    }
  }

  baseSession(kind, ev, stage, scale) {
    return {
      kind,
      pointerId: ev.pointerId,
      stage,
      svg: stage.querySelector('svg'),
      startX: ev.clientX,
      startY: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
      unit: 1 / (scale || 1),
      moved: false
    };
  }

  beginNode(ev, stage, nodeEl) {
    const svg = stage.querySelector('svg');
    const blk = this.hooks.findBlock(stage.dataset.wbStage);
    if (!blk || !svg || this.hooks.onNodePress(stage, nodeEl, ev) === false) {
      return;
    }
    const scene = this.hooks.parseScene(blk.content);
    const drag = createNodeDrag(svg, scene, nodeEl);
    const scale = svgMetrics(svg)?.scale;
    const base = this.baseSession('node', ev, stage, scale);
    this.active = { ...base, ...drag, delta: { dx: 0, dy: 0 } };
  }

  beginPan(ev, stage) {
    const svg = stage.querySelector('svg');
    const m = svg && svgMetrics(svg);
    if (!m) {
      return;
    }
    this.active = {
      ...this.baseSession('pan', ev, stage, m.scale),
      vb: readViewBox(svg)
    };
  }

  onPointerDown(ev) {
    if (ev.button !== 0 && ev.button !== 1) {
      return;
    }
    const stage = ev.target.closest?.('[data-wb-stage]');
    if (!stage || ev.target.closest('button, input, form')) {
      return;
    }
    this.pointers.set(ev.pointerId, {
      stage,
      x: ev.clientX,
      y: ev.clientY
    });
    if (this.pointers.size === 2) {
      this.beginPinch(stage);
      return;
    }
    if (this.pointers.size > 1) {
      return;
    }
    const nodeEl = ev.target.closest('.wb-node');
    if (nodeEl && ev.button === 0) {
      this.beginNode(ev, stage, nodeEl);
    } else {
      this.beginPan(ev, stage);
    }
  }

  beginPinch(stage) {
    const svg = stage?.querySelector('svg');
    if (!svg || this.active?.stage !== stage) {
      return;
    }
    this.active.nodeEl?.classList.remove(IS_DRAGGING);
    this.active = null;
    const snap = pinchSnapshot(this.pointers);
    this.pinch = {
      stage,
      svg,
      start: snap,
      latest: snap,
      vb: readViewBox(svg)
    };
    stage.classList.add(IS_PANNING);
    stage.style.touchAction = 'none';
    for (const id of this.pointers.keys()) {
      stage.setPointerCapture?.(id);
    }
  }

  markMoved(a) {
    a.moved = true;
    const cls = a.kind === 'node' ? 'is-dragging-node' : IS_PANNING;
    a.stage.classList.add(cls);
    a.stage.style.touchAction = 'none';
    a.stage.setPointerCapture?.(a.pointerId);
    a.nodeEl?.classList.add(IS_DRAGGING);
  }

  onPointerMove(ev) {
    const pt = this.pointers.get(ev.pointerId);
    if (pt) {
      pt.x = ev.clientX;
      pt.y = ev.clientY;
    }
    if (this.pinch && this.pointers.size >= 2) {
      this.pinch.latest = pinchSnapshot(this.pointers);
      this.schedule();
      return;
    }
    const a = this.active;
    if (!a || ev.pointerId !== a.pointerId) {
      return;
    }
    a.lastX = ev.clientX;
    a.lastY = ev.clientY;
    const dist = Math.hypot(a.lastX - a.startX, a.lastY - a.startY);
    if (!a.moved && dist < DRAG_SLOP_PX) {
      return;
    }
    if (!a.moved) {
      this.markMoved(a);
    }
    this.schedule();
  }

  flush() {
    this.rafId = 0;
    if (this.pinch) {
      this.applyPinch();
      return;
    }
    const a = this.active;
    if (!a?.moved) {
      return;
    }
    const dx = (a.lastX - a.startX) * a.unit;
    const dy = (a.lastY - a.startY) * a.unit;
    if (a.kind === 'node') {
      a.delta = paintNodeDelta(a, dx, dy);
    } else {
      writeViewBox(a.svg, { ...a.vb, x: a.vb.x - dx, y: a.vb.y - dy });
      this.hooks.onViewChange?.(a.stage);
    }
  }

  applyPinch() {
    const p = this.pinch;
    const factor = p.start.dist / p.latest.dist;
    const focus = clientToSvgFocus(p.svg, p.start.cx, p.start.cy);
    const zoomed = zoomBoardView(p.vb, factor, focus);
    const m = svgMetrics(p.svg);
    const panX = m ? (p.start.cx - p.latest.cx) / m.scale : 0;
    const panY = m ? (p.start.cy - p.latest.cy) / m.scale : 0;
    writeViewBox(p.svg, {
      ...zoomed,
      x: zoomed.x + panX,
      y: zoomed.y + panY
    });
    this.hooks.onViewChange?.(p.stage);
  }

  resetStageFlags(stage) {
    stage.classList.remove('is-dragging-node', IS_PANNING);
    if (this.pointers.size === 0) {
      stage.style.touchAction = '';
    }
  }

  finishActive(a, cancelled) {
    if (!a.moved) {
      if (!cancelled && a.kind !== 'node') {
        this.hooks.onTapCanvas?.(a.stage);
      }
      return;
    }
    if (cancelled && a.kind === 'node') {
      restoreNodeDrag(a);
      return;
    }
    if (a.kind === 'node') {
      this.hooks.onDropNode?.(a.stage, a.nodeId, a.delta);
    }
  }

  onPointerEnd(ev, cancelled) {
    const pt = this.pointers.get(ev.pointerId);
    this.pointers.delete(ev.pointerId);
    pt?.stage?.releasePointerCapture?.(ev.pointerId);
    if (this.pinch) {
      this.resetStageFlags(this.pinch.stage);
      this.pinch = null;
    }
    const a = this.active;
    if (!a || ev.pointerId !== a.pointerId) {
      return;
    }
    if (a.moved && !cancelled) {
      a.lastX = ev.clientX;
      a.lastY = ev.clientY;
      this.flush();
    }
    this.active = null;
    if (this.rafId) {
      globalThis.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    a.nodeEl?.classList.remove(IS_DRAGGING);
    this.resetStageFlags(a.stage);
    this.finishActive(a, cancelled);
  }
}
