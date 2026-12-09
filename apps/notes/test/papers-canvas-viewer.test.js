import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCommandBlock,
  filterSlashCommands
} from '../src/domain/commands.js';
import { NotesStore } from '../src/state/store.js';
import { renderHtmlCanvasBlock } from '../src/ui/canvas-html.js';
import {
  CanvasViewerController,
  clampViewerZoom,
  computeFitZoom,
  zoomAround
} from '../src/ui/canvas-viewer.js';

function fakeEl() {
  const classes = new Set();
  return {
    style: {},
    textContent: '',
    clientWidth: 1200,
    clientHeight: 700,
    offsetWidth: 960,
    offsetHeight: 640,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, on) => {
        const next = on === undefined ? !classes.has(c) : Boolean(on);
        if (next) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
        return next;
      }
    },
    setAttribute(k, v) {
      this[k] = v;
    },
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 1200,
      height: 700
    }),
    setPointerCapture() {},
    releasePointerCapture() {}
  };
}

function mountFakeViewer(store) {
  const prevCss = globalThis.CSS;
  globalThis.CSS = globalThis.CSS || { escape: (s) => String(s) };
  const stage = fakeEl();
  const board = fakeEl();
  const label = fakeEl();
  stage.querySelector = (sel) => {
    return sel === '[data-cv-artboard]' ? board : label;
  };
  const root = { querySelector: () => stage, addEventListener() {} };
  const ctrl = new CanvasViewerController(root, store);
  store.ui.fullscreenBlockId = 'blk_c1';
  ctrl.syncBlock();
  return { ctrl, stage, board, label, prevCss };
}

function dragTwentyFrames(ctrl, stage, queue) {
  const target = {
    closest: (sel) => (sel === '[data-cv-stage]' ? stage : null)
  };
  ctrl.onPointerDown({
    pointerId: 1,
    pointerType: 'mouse',
    clientX: 100,
    clientY: 100,
    target
  });
  for (let i = 1; i <= 20; i += 1) {
    ctrl.onPointerMove({
      pointerId: 1,
      clientX: 100 + i * 5,
      clientY: 100 + i * 3
    });
  }
  assert.equal(queue.length, 1, 'moves coalesced into one frame');
  queue.splice(0).forEach((cb) => cb());
}

test('Slash menu drops whiteboard editor and routes board to HTML', () => {
  assert.equal(buildCommandBlock('whiteboard'), null);
  for (const q of ['whiteboard', 'baiban', 'huaban', '画板']) {
    const hits = filterSlashCommands(q);
    assert.ok(hits.length >= 1, q);
    assert.equal(hits[0].id, 'html_canvas');
  }
  const htmlCmd = filterSlashCommands('').find((c) => c.id === 'html_canvas');
  const built = buildCommandBlock(htmlCmd.id);
  assert.equal(built.block.kind, 'html_canvas');
});

test('HTML canvas exposes inline zoom button and pan-zoom stage', () => {
  const blk = {
    id: 'blk_c1',
    kind: 'html_canvas',
    content: '<div>Chart</div>',
    props: { title: '简报' }
  };
  const inline = renderHtmlCanvasBlock(blk, { isRaw: false, isFull: false });
  assert.match(inline, /放大/);
  assert.match(inline, /cv-open-fab/);
  assert.ok(!inline.includes('cv-stage'));

  const full = renderHtmlCanvasBlock(blk, { isRaw: false, isFull: true });
  assert.match(full, /data-cv-stage="blk_c1"/);
  assert.match(full, /data-cv-artboard/);
  assert.match(full, /data-cv-zoom="fit"/);
  assert.match(full, /data-cv-mode/);
});

test('Zoom math preserves cursor anchor and fits artboard to screen', () => {
  const start = { zoom: 1, tx: 20, ty: -10 };
  const cx = 140;
  const cy = 80;
  const beforeX = (cx - start.tx) / start.zoom;
  const beforeY = (cy - start.ty) / start.zoom;
  const next = zoomAround(start, 2, cx, cy);
  assert.ok(Math.abs((cx - next.tx) / next.zoom - beforeX) < 1e-9);
  assert.ok(Math.abs((cy - next.ty) / next.zoom - beforeY) < 1e-9);
  assert.equal(clampViewerZoom(99), 4);
  assert.equal(clampViewerZoom(0.01), 0.25);

  const phoneFit = computeFitZoom(390, 760, 960, 640);
  assert.ok(phoneFit > 0.3 && phoneFit < 0.4);
  const deskFit = computeFitZoom(1440, 900, 960, 640);
  assert.equal(deskFit, 1);
});

test('Pan and zoom work in rAF without store renders', () => {
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const queue = [];
  const step = () => queue.splice(0).forEach((cb) => cb());
  globalThis.requestAnimationFrame = (cb) => queue.push(cb);
  globalThis.cancelAnimationFrame = () => {};
  const store = new NotesStore();
  let renders = 0;
  store.subscribe(() => {
    renders += 1;
  });
  const env = mountFakeViewer(store);
  try {
    step();
    assert.match(env.board.style.transform, /scale\(0\.944\)/);
    assert.equal(env.label.textContent, '94%');
    dragTwentyFrames(env.ctrl, env.stage, queue);
    assert.match(env.board.style.transform, /100\.0px/);
    assert.match(env.board.style.transform, /60\.0px/);
    assert.equal(renders, 0, 'panning never triggers store renders');

    env.ctrl.handleAction('in');
    assert.equal(env.label.textContent, '118%');
    env.ctrl.fit();
    assert.equal(env.label.textContent, '94%');

    const modeBtn = fakeEl();
    modeBtn.closest = () => env.stage;
    env.ctrl.toggleMode(modeBtn);
    assert.equal(env.stage.classList.contains('is-interactive'), true);
    assert.equal(modeBtn.textContent, '拖拽看图');
    env.ctrl.onPointerEnd({ pointerId: 1 });
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.CSS = env.prevCss;
  }
});
