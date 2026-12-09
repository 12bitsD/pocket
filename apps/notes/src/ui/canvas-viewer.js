import { dispatchCanvasClick } from './block-presets.js';
import { renderCanvasViewerOverlay } from './canvas-html.js';
import {
  clampViewerZoom,
  computeFitZoom,
  ensureViewerHost,
  pinchInfo,
  stagePoint,
  zoomAround
} from './canvas-viewport-math.js';
import { handleFocusOut } from './form-handlers.js';
import { playTactileCue } from './tactile.js';

export { clampViewerZoom, computeFitZoom, zoomAround };

const IS_INTERACTIVE = 'is-interactive';

export class CanvasViewerController {
  constructor(root, store) {
    this.root = root;
    this.store = store;
    this.blockId = null;
    this.view = { zoom: 1, tx: 0, ty: 0 };
    this.pointers = new Map();
    this.pan = null;
    this.pinch = null;
    this.rafId = 0;
    this.touched = false;
    store.subscribe(() => this.syncBlock());
    root.addEventListener('pocket-canvas-resized', () => {
      if (!this.touched) {
        this.fit();
      }
    });
  }

  stage() {
    if (!this.blockId) {
      return null;
    }
    return this.root.querySelector(
      `[data-cv-stage="${CSS.escape(this.blockId)}"]`
    );
  }

  renderOverlay(next) {
    if (!this.root.id) {
      return;
    }
    const note = this.store.activeNote();
    const blk = (note?.blocks || []).find((b) => b.id === next) || null;
    const isRaw = Boolean(next && this.store.ui.rawBlockIds?.has(next));
    const sig = `${next || ''}:${isRaw}:${blk?.content || ''}`;
    this.root.hidden = !blk;
    if (sig !== this.sig) {
      this.sig = sig;
      this.root.innerHTML = blk
        ? renderCanvasViewerOverlay(blk, { isRaw })
        : '';
    }
  }

  syncBlock() {
    const next = this.store.ui.fullscreenBlockId || null;
    const changed = next !== this.blockId;
    if (changed) {
      this.blockId = next;
      this.touched = false;
      this.pointers.clear();
      this.pan = null;
      this.pinch = null;
      this.view = { zoom: 1, tx: 0, ty: 0 };
    }
    this.renderOverlay(next);
    if (next && changed) {
      globalThis.requestAnimationFrame(() => this.fit());
    }
  }

  paint() {
    const stage = this.stage();
    const board = stage?.querySelector('[data-cv-artboard]');
    if (!board) {
      return;
    }
    const { zoom, tx, ty } = this.view;
    board.style.transform =
      `translate(calc(-50% + ${tx.toFixed(1)}px), ` +
      `calc(-50% + ${ty.toFixed(1)}px)) scale(${zoom.toFixed(3)})`;
    const label = stage.querySelector('[data-cv-zoom-label]');
    if (label) {
      label.textContent = `${Math.round(zoom * 100)}%`;
    }
  }

  schedule() {
    if (!this.rafId) {
      this.rafId = globalThis.requestAnimationFrame(() => this.flush());
    }
  }

  setView(next) {
    this.view = next;
    this.paint();
  }

  zoomBy(factor, cx = 0, cy = 0) {
    this.touched = true;
    this.setView(zoomAround(this.view, this.view.zoom * factor, cx, cy));
  }

  fit() {
    const stage = this.stage();
    const board = stage?.querySelector('[data-cv-artboard]');
    if (!stage || !board) {
      return;
    }
    const zoom = computeFitZoom(
      stage.clientWidth,
      stage.clientHeight,
      board.offsetWidth,
      board.offsetHeight
    );
    this.setView({ zoom, tx: 0, ty: 0 });
  }

  onPointerDown(ev) {
    const stage = ev.target.closest?.('[data-cv-stage]');
    if (!stage || ev.target.closest('.cv-hud, button, textarea')) {
      return;
    }
    const interactive = stage.classList.contains(IS_INTERACTIVE);
    if (interactive && ev.pointerType === 'mouse') {
      return;
    }
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.pointers.size === 1 && interactive) {
      return;
    }
    stage.setPointerCapture?.(ev.pointerId);
    if (this.pointers.size === 2) {
      stage.style.touchAction = 'none';
      const snap = pinchInfo(this.pointers);
      this.pan = null;
      this.pinch = { stage, start: snap, latest: snap, view: { ...this.view } };
    } else if (this.pointers.size === 1) {
      this.touched = true;
      this.pan = {
        stage,
        x: ev.clientX,
        y: ev.clientY,
        latestX: ev.clientX,
        latestY: ev.clientY
      };
      stage.classList.add('is-panning');
    }
  }

  onPointerMove(ev) {
    const pt = this.pointers.get(ev.pointerId);
    if (!pt) {
      return;
    }
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    if (this.pinch && this.pointers.size >= 2) {
      this.pinch.latest = pinchInfo(this.pointers);
    } else if (this.pan) {
      this.pan.latestX = ev.clientX;
      this.pan.latestY = ev.clientY;
    }
    this.schedule();
  }

  flush() {
    this.rafId = 0;
    if (this.pinch) {
      this.flushPinch();
      return;
    }
    if (this.pan) {
      const dx = this.pan.latestX - this.pan.x;
      const dy = this.pan.latestY - this.pan.y;
      const next = {
        zoom: this.view.zoom,
        tx: this.view.tx + dx,
        ty: this.view.ty + dy
      };
      this.setView(next);
      this.pan.x = this.pan.latestX;
      this.pan.y = this.pan.latestY;
    }
  }

  flushPinch() {
    const p = this.pinch;
    const scale = p.latest.dist / p.start.dist;
    const origin = stagePoint(p.stage, p.latest.cx, p.latest.cy);
    const zoomed = zoomAround(p.view, p.view.zoom * scale, origin.x, origin.y);
    this.setView({
      zoom: zoomed.zoom,
      tx: zoomed.tx + (p.latest.cx - p.start.cx),
      ty: zoomed.ty + (p.latest.cy - p.start.cy)
    });
  }

  onPointerEnd(ev) {
    const stage = this.pan?.stage || this.pinch?.stage;
    this.pointers.delete(ev.pointerId);
    stage?.releasePointerCapture?.(ev.pointerId);
    if (this.pointers.size < 2) {
      this.pinch = null;
    }
    if (this.pointers.size === 0) {
      this.pan = null;
      stage?.classList.remove('is-panning');
      if (stage) {
        stage.style.touchAction = '';
      }
    }
  }

  toggleMode(btn) {
    const stage = btn.closest('[data-cv-stage]');
    if (!stage) {
      return;
    }
    const on = stage.classList.toggle(IS_INTERACTIVE);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('accent', on);
    btn.textContent = on ? '拖拽看图' : '操作画板';
    this.store.flash(on ? '可直接操作画板内容' : '拖拽平移 · 滚轮或双指缩放');
    playTactileCue(this.store, 'toggle');
  }

  handleAction(action) {
    if (action === 'in') {
      this.zoomBy(1.25);
    } else if (action === 'out') {
      this.zoomBy(1 / 1.25);
    } else if (action === 'reset') {
      this.setView({ zoom: 1, tx: 0, ty: 0 });
    } else if (action === 'fit') {
      this.fit();
    }
  }
}

function handleOverlayClick(ev, ctrl, store) {
  const zoomBtn = ev.target.closest?.('[data-cv-zoom]');
  const modeBtn = ev.target.closest?.('[data-cv-mode]');
  const closeBtn = ev.target.closest?.('[data-cv-close]');
  const barBtn = ev.target.closest?.('.canvas-actions [data-toggle-full], ' +
    '.canvas-actions [data-toggle-raw], .canvas-actions [data-download-html]');
  if (zoomBtn) {
    ctrl.handleAction(zoomBtn.dataset.cvZoom);
    playTactileCue(store, 'tap');
  } else if (modeBtn) {
    ctrl.toggleMode(modeBtn);
  } else if (closeBtn) {
    store.ui.fullscreenBlockId = null;
    store.emitUi();
  } else if (barBtn) {
    dispatchCanvasClick(barBtn.dataset, store);
  }
}

function bindStageSurface(surface, ctrl) {
  surface.addEventListener('pointerdown', (ev) => ctrl.onPointerDown(ev));
  surface.addEventListener(
    'wheel',
    (ev) => {
      const stage = ev.target.closest?.('[data-cv-stage]');
      if (!stage) {
        return;
      }
      ev.preventDefault();
      const pt = stagePoint(stage, ev.clientX, ev.clientY);
      ctrl.zoomBy(Math.exp(-ev.deltaY * 0.0018), pt.x, pt.y);
    },
    { passive: false }
  );
  surface.addEventListener('dblclick', (ev) => {
    const stage = ev.target.closest?.('[data-cv-stage]');
    if (!stage || ev.target.closest('.cv-hud, button, textarea')) {
      return;
    }
    const pt = stagePoint(stage, ev.clientX, ev.clientY);
    const target = ctrl.view.zoom < 1.5 ? 2 : 1;
    ctrl.touched = true;
    ctrl.setView(zoomAround(ctrl.view, target, pt.x, pt.y));
  });
}

export function bindCanvasViewer(root, store) {
  const host = ensureViewerHost(root);
  const ctrl = new CanvasViewerController(host, store);
  bindStageSurface(host, ctrl);
  globalThis.addEventListener('pointermove', (ev) => ctrl.onPointerMove(ev));
  globalThis.addEventListener('pointerup', (ev) => ctrl.onPointerEnd(ev));
  globalThis.addEventListener('pointercancel', (ev) => ctrl.onPointerEnd(ev));
  host.addEventListener('click', (ev) => handleOverlayClick(ev, ctrl, store));
  host.addEventListener('focusout', (ev) => handleFocusOut(ev, store));
  return ctrl;
}
