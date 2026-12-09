import {
  fitBoardView,
  parseBoardScene,
  zoomBoardView
} from '../domain/whiteboard-ops.js';
import { wbRenameFormHtml } from './whiteboard.js';

const ZOOM_STEP = 1.2;

export function findBlock(store, bid) {
  return (store.activeNote()?.blocks || []).find((b) => b.id === bid) || null;
}

export function nodeSelector(nodeId) {
  return `[data-wb-el="${String(nodeId).replace(/"/g, '\\"')}"]`;
}

function findStage(root, blockId) {
  return blockId
    ? root.querySelector(`[data-wb-stage="${CSS.escape(blockId)}"]`)
    : null;
}

function syncNodeActionButtons(root, blockId, nodeId) {
  const sel = '[data-wb-del], [data-wb-rename]';
  for (const btn of root.querySelectorAll(sel)) {
    const owner = btn.dataset.wbDel || btn.dataset.wbRename;
    const match = Boolean(blockId && owner === blockId && nodeId);
    btn.hidden = !match;
    btn.dataset.node = match ? nodeId : '';
  }
}

export function selectWbNodeInPlace(root, store, blockId, nodeId) {
  store.ui.selectedWbNode = blockId && nodeId ? { blockId, nodeId } : null;
  for (const el of root.querySelectorAll('.wb-node.is-selected')) {
    el.classList.remove('is-selected');
  }
  syncNodeActionButtons(root, blockId, nodeId);
  const stage = findStage(root, blockId);
  if (stage && nodeId) {
    stage.querySelector(nodeSelector(nodeId))?.classList.add('is-selected');
  }
}

export function closeWbRenameInPlace(root, store) {
  store.ui.wbRenameTarget = null;
  for (const el of root.querySelectorAll('.wb-rename-overlay')) {
    el.remove();
  }
}

export function openWbRenameInPlace(root, store, stage, nodeEl) {
  const blk = findBlock(store, stage.dataset.wbStage);
  const nodeId = nodeEl?.dataset.wbEl;
  const scene = blk ? parseBoardScene(blk.content) : null;
  const node = scene?.elements.find((e) => e.id === nodeId);
  if (!blk || !node) {
    return;
  }
  closeWbRenameInPlace(root, store);
  store.ui.wbRenameTarget = {
    blockId: blk.id,
    nodeId,
    label: node.label || ''
  };
  stage.insertAdjacentHTML(
    'afterbegin',
    wbRenameFormHtml(blk.id, nodeId, node.label || '')
  );
  const inp = stage.querySelector('.wb-rename-overlay input');
  inp?.focus();
  inp?.select();
}

export function syncZoomLabel(stage) {
  const svg = stage.querySelector('svg');
  const label = stage.parentElement?.querySelector('.wb-zoom-label');
  const vb = svg?.viewBox?.baseVal;
  const baseW = Number(svg?.dataset.wbBaseW) || vb?.width;
  if (label && vb?.width && baseW) {
    label.textContent = `${Math.round((baseW / vb.width) * 100)}%`;
  }
}

function fitStageView(svg, shapes) {
  const base = {
    width: Number(svg.dataset.wbBaseW) || 760,
    height: Number(svg.dataset.wbBaseH) || 260
  };
  const vb = fitBoardView(shapes, base);
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${vb.height}`);
}

export function applyBoardZoom(
  stage,
  mode,
  focus = { x: 0.5, y: 0.5 },
  shapes = []
) {
  const svg = stage?.querySelector('svg');
  if (!svg) {
    return;
  }
  if (mode === 'fit') {
    fitStageView(svg, shapes);
  } else {
    const factor = mode === 'in' ? 1 / ZOOM_STEP : ZOOM_STEP;
    const next = zoomBoardView(svg.viewBox.baseVal, factor, focus);
    svg.setAttribute(
      'viewBox',
      `${next.x} ${next.y} ${next.width} ${next.height}`
    );
  }
  syncZoomLabel(stage);
}

function syncConnectStage(stage, blockId, sourceId) {
  const on = Boolean(blockId && stage.dataset.wbStage === blockId);
  stage.classList.toggle('is-connecting', on);
  const hint = stage.querySelector('[data-wb-hint]');
  if (hint) {
    hint.hidden = !on;
  }
  for (const el of stage.querySelectorAll('.is-connect-source')) {
    el.classList.remove('is-connect-source');
  }
  if (on && sourceId) {
    const src = stage.querySelector(nodeSelector(sourceId));
    src?.classList.add('is-connect-source');
  }
}

export function setWbConnectMode(root, store, blockId, sourceId = null) {
  store.ui.wbConnect = blockId ? { blockId, sourceId } : null;
  for (const stage of root.querySelectorAll('[data-wb-stage]')) {
    syncConnectStage(stage, blockId, sourceId);
  }
  for (const btn of root.querySelectorAll('[data-wb-connect]')) {
    const on = Boolean(blockId && btn.dataset.wbConnect === blockId);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('accent', on);
  }
}
