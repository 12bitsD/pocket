import {
  connectWhiteboardNodes,
  deleteWhiteboardNode,
  moveWhiteboardNode,
  parseBoardScene
} from '../domain/whiteboard-ops.js';
import { syncBlockRowSig } from './reconcile-blocks.js';
import { playTactileCue } from './tactile.js';
import { BoardGestureController } from './whiteboard-gesture.js';
import {
  clientToSvgFocus,
  createNodeDrag,
  paintNodeDelta
} from './whiteboard-geometry.js';
import {
  applyBoardZoom,
  closeWbRenameInPlace,
  findBlock,
  nodeSelector,
  openWbRenameInPlace,
  selectWbNodeInPlace,
  setWbConnectMode,
  syncZoomLabel
} from './whiteboard-view-state.js';

export {
  closeWbRenameInPlace,
  selectWbNodeInPlace,
  setWbConnectMode
};

const ARROW_KEYS = Object.freeze({
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0]
});

function commitBoardMove(store, { stage, nodeId, delta }) {
  if (!delta.dx && !delta.dy) {
    return;
  }
  const bid = stage.dataset.wbStage;
  const note = store.activeNote();
  const blk = findBlock(store, bid);
  if (!note || !blk) {
    return;
  }
  const next = moveWhiteboardNode(blk.content, nodeId, delta.dx, delta.dy);
  store.saveBlockDebounced(note, bid, { content: next });
  const row = stage.closest('[data-block-wrap]');
  syncBlockRowSig(row, blk, store.ui.editingBlockId);
}

function stageShapes(store, stage) {
  const blk = stage ? findBlock(store, stage.dataset.wbStage) : null;
  const scene = blk ? parseBoardScene(blk.content) : null;
  return (scene?.elements || []).filter((e) => e.type !== 'arrow');
}

function handleConnectPick(root, store, stage, nodeEl) {
  const bid = stage.dataset.wbStage;
  const nodeId = nodeEl.dataset.wbEl;
  const conn = store.ui.wbConnect;
  if (!conn?.sourceId) {
    setWbConnectMode(root, store, bid, nodeId);
    playTactileCue(store, 'tap');
    return;
  }
  const blk = findBlock(store, bid);
  const next = blk
    ? connectWhiteboardNodes(blk.content, conn.sourceId, nodeId)
    : null;
  setWbConnectMode(root, store, null);
  if (blk && next && next !== blk.content) {
    store.updateBlock(bid, { content: next }, '白板连线');
    playTactileCue(store, 'complete');
  }
}

function isEditableTarget(target) {
  return Boolean(
    target?.closest?.('input, textarea, select, [contenteditable="true"]')
  );
}

function nudgeSelectedNode(root, store, ev) {
  const sel = store.ui.selectedWbNode;
  const stage = sel
    ? root.querySelector(`[data-wb-stage="${CSS.escape(sel.blockId)}"]`)
    : null;
  const nodeEl = stage?.querySelector(nodeSelector(sel.nodeId));
  const blk = sel ? findBlock(store, sel.blockId) : null;
  if (!stage || !nodeEl || !blk) {
    return;
  }
  ev.preventDefault();
  const [ux, uy] = ARROW_KEYS[ev.key];
  const step = ev.shiftKey ? 16 : 4;
  const drag = createNodeDrag(
    stage.querySelector('svg'),
    parseBoardScene(blk.content),
    nodeEl
  );
  const delta = paintNodeDelta(drag, ux * step, uy * step);
  commitBoardMove(store, { stage, nodeId: sel.nodeId, delta });
}

function deleteSelectedNode(root, store) {
  const sel = store.ui.selectedWbNode;
  const blk = sel ? findBlock(store, sel.blockId) : null;
  if (!blk) {
    return;
  }
  const next = deleteWhiteboardNode(blk.content, sel.nodeId);
  selectWbNodeInPlace(root, store, null, null);
  store.updateBlock(blk.id, { content: next }, '删除白板节点');
  playTactileCue(store, 'delete');
}

function renameSelectedNode(root, store) {
  const sel = store.ui.selectedWbNode;
  const stage = root.querySelector(
    `[data-wb-stage="${CSS.escape(sel.blockId)}"]`
  );
  const nodeEl = stage?.querySelector(nodeSelector(sel.nodeId));
  if (stage && nodeEl) {
    openWbRenameInPlace(root, store, stage, nodeEl);
  }
}

function handleWbEscape(root, store) {
  if (store.ui.wbRenameTarget) {
    closeWbRenameInPlace(root, store);
    return true;
  }
  if (store.ui.wbConnect) {
    setWbConnectMode(root, store, null);
    return true;
  }
  return false;
}

export function handleWbKeydown(ev, root, store) {
  if (ev.key === 'Escape') {
    return handleWbEscape(root, store);
  }
  if (isEditableTarget(ev.target) || !store.ui.selectedWbNode) {
    return false;
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    ev.preventDefault();
    deleteSelectedNode(root, store);
    return true;
  }
  if (ev.key === 'Enter' && !ev.target.closest?.('button, a')) {
    ev.preventDefault();
    renameSelectedNode(root, store);
    return true;
  }
  if (ARROW_KEYS[ev.key]) {
    nudgeSelectedNode(root, store, ev);
    return true;
  }
  return false;
}

function bindBoardClicks(root, store) {
  root.addEventListener('click', (ev) => {
    const zoomBtn = ev.target.closest('[data-wb-zoom]');
    const connBtn = ev.target.closest('[data-wb-connect]');
    const renameBtn = ev.target.closest('[data-wb-rename]');
    if (zoomBtn) {
      const s = root.querySelector(
        `[data-wb-stage="${CSS.escape(zoomBtn.dataset.wbZoom)}"]`
      );
      applyBoardZoom(s, zoomBtn.dataset.dir, undefined, stageShapes(store, s));
    } else if (connBtn) {
      const bid = connBtn.dataset.wbConnect;
      const next = store.ui.wbConnect?.blockId === bid ? null : bid;
      setWbConnectMode(root, store, next);
    } else if (renameBtn) {
      const s = root.querySelector(
        `[data-wb-stage="${CSS.escape(renameBtn.dataset.wbRename)}"]`
      );
      const nodeEl = s?.querySelector(nodeSelector(renameBtn.dataset.node));
      if (s && nodeEl) {
        openWbRenameInPlace(root, store, s, nodeEl);
      }
    } else if (ev.target.closest('[data-wb-cancel-rename]')) {
      closeWbRenameInPlace(root, store);
    }
  });
}

function createGestureHooks(root, store) {
  return {
    findBlock: (bid) => findBlock(store, bid),
    parseScene: parseBoardScene,
    onNodePress(stage, nodeEl) {
      if (store.ui.wbConnect?.blockId === stage.dataset.wbStage) {
        handleConnectPick(root, store, stage, nodeEl);
        return false;
      }
      if (store.ui.wbConnect) {
        return false;
      }
      const blk = findBlock(store, stage.dataset.wbStage);
      selectWbNodeInPlace(root, store, blk.id, nodeEl.dataset.wbEl);
      playTactileCue(store, 'tap');
      return true;
    },
    onTapCanvas() {
      if (store.ui.selectedWbNode) {
        selectWbNodeInPlace(root, store, null, null);
      }
    },
    onDropNode(stage, nodeId, delta) {
      commitBoardMove(store, { stage, nodeId, delta });
      if (delta.dx || delta.dy) {
        playTactileCue(store, 'commit');
      }
    },
    onViewChange: syncZoomLabel
  };
}

function bindBoardWheel(root) {
  root.addEventListener(
    'wheel',
    (ev) => {
      const stage = ev.target.closest?.('[data-wb-stage]');
      if (stage && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        const svg = stage.querySelector('svg');
        const focus = clientToSvgFocus(svg, ev.clientX, ev.clientY);
        applyBoardZoom(stage, ev.deltaY < 0 ? 'in' : 'out', focus);
      }
    },
    { passive: false }
  );
}

export function bindWhiteboardInteractions(root, store) {
  const gestures = new BoardGestureController(createGestureHooks(root, store));
  root.addEventListener('pointerdown', (ev) => gestures.onPointerDown(ev));
  root.addEventListener('dblclick', (ev) => {
    const stage = ev.target.closest('[data-wb-stage]');
    const nodeEl = ev.target.closest('.wb-node');
    if (stage && nodeEl) {
      openWbRenameInPlace(root, store, stage, nodeEl);
    }
  });
  bindBoardWheel(root);
  globalThis.addEventListener('pointermove', (ev) =>
    gestures.onPointerMove(ev)
  );
  globalThis.addEventListener('pointerup', (ev) =>
    gestures.onPointerEnd(ev, false)
  );
  globalThis.addEventListener('pointercancel', (ev) =>
    gestures.onPointerEnd(ev, true)
  );
  bindBoardClicks(root, store);
}
