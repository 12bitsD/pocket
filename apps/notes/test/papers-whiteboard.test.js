import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  computeEdgeGeometry,
  connectWhiteboardNodes,
  fitBoardView,
  moveWhiteboardNode,
  nodeBox,
  parseBoardScene,
  zoomBoardView
} from '../src/domain/whiteboard-ops.js';
import { NotesStore } from '../src/state/store.js';
import { BoardGestureController } from '../src/ui/whiteboard-gesture.js';
import {
  createNodeDrag,
  paintNodeDelta,
  restoreNodeDrag
} from '../src/ui/whiteboard-geometry.js';

function fakeEl(attrs = {}) {
  const classes = new Set();
  const style = {};
  return {
    attrs: { ...attrs },
    style,
    dataset: {},
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c))
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    removeAttribute(k) {
      delete this.attrs[k];
    }
  };
}

function fakeSvg(vb = { x: 0, y: 0, width: 800, height: 400 }) {
  const svg = fakeEl();
  const edges = new Map();
  svg.viewBox = { baseVal: { ...vb } };
  svg.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 800,
    height: 400
  });
  svg.addEdge = (id) => {
    const poly = fakeEl();
    const label = fakeEl();
    const group = fakeEl();
    group.querySelector = (sel) => {
      if (sel === 'polyline') {
        return poly;
      }
      return sel === '.wb-edge-label' ? label : null;
    };
    edges.set(id, { poly, label, group });
  };
  svg.querySelector = (sel) => {
    const m = /^\[data-wb-edge="(.+)"\]$/.exec(sel);
    return m ? edges.get(m[1])?.group || null : null;
  };
  svg.edge = (id) => edges.get(id);
  return svg;
}

function fakeStage(svg) {
  const stage = fakeEl();
  stage.dataset.wbStage = 'blk_wb';
  stage.querySelector = (sel) => (sel === 'svg' ? svg : null);
  stage.setPointerCapture = () => {};
  stage.releasePointerCapture = () => {};
  stage.closest = () => null;
  return stage;
}

function twoNodeScene() {
  const base = JSON.stringify({
    type: 'pocket-whiteboard',
    version: 1,
    elements: [
      { id: 'n1', type: 'rectangle', x: 40, y: 40, width: 160, height: 60 },
      { id: 'n2', type: 'rectangle', x: 360, y: 40, width: 160, height: 60 }
    ]
  });
  return connectWhiteboardNodes(base, 'n1', 'n2', '依赖');
}

function withRafQueue(fn) {
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const queue = new Map();
  let seq = 0;
  globalThis.requestAnimationFrame = (cb) => {
    seq += 1;
    queue.set(seq, cb);
    return seq;
  };
  globalThis.cancelAnimationFrame = (id) => queue.delete(id);
  const step = () => {
    const batch = [...queue.values()];
    queue.clear();
    batch.forEach((cb) => cb());
  };
  try {
    fn({ queue, step });
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  }
}

function pointerTarget(stage, nodeEl) {
  return {
    closest: (sel) => {
      if (sel === '[data-wb-stage]') {
        return stage;
      }
      if (sel === '.wb-node') {
        return nodeEl;
      }
      return null;
    }
  };
}

function mountLiveScene() {
  const content = twoNodeScene();
  const scene = parseBoardScene(content);
  const svg = fakeSvg();
  const edgeId = scene.elements.find((e) => e.type === 'arrow').id;
  svg.addEdge(edgeId);
  const nodeEl = fakeEl();
  nodeEl.dataset.wbEl = 'n1';
  return { content, scene, svg, edgeId, nodeEl };
}

test('Live drag geometry matches persisted whiteboard edge routing', () => {
  const env = mountLiveScene();
  const drag = createNodeDrag(env.svg, env.scene, env.nodeEl);
  paintNodeDelta(drag, 10, 20);
  paintNodeDelta(drag, 30, 80);
  const delta = paintNodeDelta(drag, 50, 140);
  assert.deepEqual(delta, { dx: 50, dy: 140 });
  assert.equal(env.nodeEl.attrs.transform, 'translate(50, 140)');

  const moved = parseBoardScene(
    moveWhiteboardNode(env.content, 'n1', delta.dx, delta.dy)
  );
  const geom = computeEdgeGeometry(
    nodeBox(moved.elements[0]),
    nodeBox(moved.elements[1])
  );
  const domEdge = env.svg.edge(env.edgeId);
  assert.equal(domEdge.poly.attrs.points, geom.poly);
  assert.equal(moved.elements[2].x, geom.x);
  assert.equal(moved.elements[2].y, geom.y);
  assert.equal(
    domEdge.label.attrs.transform,
    `translate(${geom.mx}, ${geom.my})`
  );

  restoreNodeDrag(drag);
  assert.equal(env.nodeEl.attrs.transform, undefined);
  const orig = computeEdgeGeometry(
    nodeBox(env.scene.elements[0]),
    nodeBox(env.scene.elements[1])
  );
  assert.equal(domEdge.poly.attrs.points, orig.poly);
});

function stubGestureSession(onDrop) {
  const env = mountLiveScene();
  env.svg.addEdge(env.edgeId);
  const stage = fakeStage(env.svg);
  const target = pointerTarget(stage, env.nodeEl);
  const gestures = new BoardGestureController({
    findBlock: () => ({ id: 'blk_wb', content: env.content }),
    parseScene: parseBoardScene,
    onNodePress: () => true,
    onDropNode: (_s, nodeId, delta) => onDrop({ nodeId, delta })
  });
  return { ...env, stage, target, gestures };
}

test('60 pointermove events batch into one rAF and commit on drop', () => {
  withRafQueue(({ queue, step }) => {
    const drops = [];
    const s = stubGestureSession((d) => drops.push(d));
    s.gestures.onPointerDown({
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 70,
      target: s.target
    });
    for (let i = 1; i <= 60; i += 1) {
      s.gestures.onPointerMove({
        pointerId: 1,
        clientX: 100 + i * 2,
        clientY: 70 + i
      });
    }
    assert.equal(queue.size, 1, 'coalesced into a single animation frame');
    assert.equal(drops.length, 0, 'zero store commits during drag');
    step();
    assert.equal(s.nodeEl.attrs.transform, 'translate(120, 60)');
    assert.ok(s.svg.edge(s.edgeId).poly.attrs.points);
    s.gestures.onPointerEnd(
      { pointerId: 1, clientX: 220, clientY: 130 },
      false
    );
    assert.equal(queue.size, 0);
    assert.deepEqual(drops, [{ nodeId: 'n1', delta: { dx: 120, dy: 60 } }]);
    assert.equal(s.stage.style.touchAction, '');
  });
});

test('Node tap keeps selection and never triggers canvas deselect', () => {
  const drops = [];
  let canvasTaps = 0;
  let nodeTaps = 0;
  const s = stubGestureSession((d) => drops.push(d));
  const gestures = new BoardGestureController({
    findBlock: () => ({ id: 'blk_wb', content: s.content }),
    parseScene: parseBoardScene,
    onNodePress: () => {
      nodeTaps += 1;
      return true;
    },
    onTapCanvas: () => {
      canvasTaps += 1;
    },
    onDropNode: (_st, nodeId, delta) => drops.push({ nodeId, delta })
  });
  gestures.onPointerDown({
    button: 0,
    pointerId: 2,
    clientX: 50,
    clientY: 50,
    target: s.target
  });
  gestures.onPointerMove({ pointerId: 2, clientX: 51, clientY: 52 });
  gestures.onPointerEnd({ pointerId: 2, clientX: 51, clientY: 52 }, false);
  assert.equal(nodeTaps, 1);
  assert.equal(canvasTaps, 0, 'tapping a node must not clear selection');
  assert.equal(drops.length, 0);
  assert.equal(s.nodeEl.attrs.transform, undefined);
});

test('Debounced quiet save coalesces bursts without UI renders', () => {
  const store = new NotesStore();
  const note = store.activeNote();
  const blk = note.blocks[0];
  let renders = 0;
  let queued = 0;
  store.subscribe(() => {
    renders += 1;
  });
  store.cloud.baseUrl = 'https://example.invalid';
  store.setQueueHandler(() => {
    queued += 1;
  });
  store.saveBlockDebounced(note, blk.id, { content: '{"v":1}' });
  store.saveBlockDebounced(note, blk.id, { content: '{"v":2}' });
  assert.equal(renders, 0, 'no render storm while adjusting board');
  assert.equal(
    blk.content,
    '{"v":2}',
    'memory state is immediately fresh'
  );
  return new Promise((resolve) => {
    setTimeout(() => {
      assert.equal(queued, 1, 'burst coalesced into one cloud patch');
      assert.equal(renders, 0);
      const last = store.state.offlineQueue.at(-1);
      assert.equal(last.params.ops[0].block.content, '{"v":2}');
      resolve();
    }, 320);
  });
});

test('Connecting the same ordered node pair twice keeps one edge', () => {
  const once = twoNodeScene();
  const twice = connectWhiteboardNodes(once, 'n1', 'n2');
  assert.equal(twice, once);
});

test('Board zoom clamps safely and fit frames all nodes', () => {
  const vb = { x: 0, y: 0, width: 800, height: 400 };
  const zoomed = zoomBoardView(vb, 0.5, { x: 0.5, y: 0.5 });
  assert.equal(zoomed.width, 400);
  assert.equal(zoomed.x, 200);
  for (let i = 0; i < 20; i += 1) {
    Object.assign(vb, zoomBoardView(vb, 0.2));
  }
  assert.ok(vb.width >= 280);
  const shapes = parseBoardScene(twoNodeScene()).elements.filter(
    (e) => e.type !== 'arrow'
  );
  const fitted = fitBoardView(shapes, { width: 800, height: 400 });
  assert.equal(fitted.x, 0);
  assert.equal(fitted.width, 360 + 160 + 48);
  assert.equal(fitted.height, 240);
});

test('Whiteboard selection and rename never invalidate the page shell', () => {
  const mainSrc = readFileSync(
    new URL('../src/main.js', import.meta.url),
    'utf8'
  );
  const sigBody = /function editorChromeSig[\s\S]*?\n\}/.exec(mainSrc)[0];
  assert.ok(!sigBody.includes('selectedWbNode'));
  assert.ok(!sigBody.includes('wbRenameTarget'));
  const css = readFileSync(
    new URL('../src/styles/notes.css', import.meta.url),
    'utf8'
  );
  assert.match(css, /^\.wb-svg\s*\{\s*width:\s*100%;\s*height:\s*clamp\(/m);
});
