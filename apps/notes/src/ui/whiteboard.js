import { escapeHtml, safeWidth } from '../domain/blocks.js';
import {
  addWhiteboardNode,
  connectWhiteboardNodes,
  deleteWhiteboardNode,
  moveWhiteboardNode,
  parseBoardScene,
  renameWhiteboardNode,
  safeNum
} from '../domain/whiteboard-ops.js';
import { ICONS } from './icons.js';

export {
  addWhiteboardNode,
  connectWhiteboardNodes,
  deleteWhiteboardNode,
  moveWhiteboardNode,
  parseBoardScene,
  renameWhiteboardNode
};

const COLOR_RE = /^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\))$/i;

function safeColor(val, fallback) {
  const s = String(val ?? '').trim();
  return COLOR_RE.test(s) ? s : fallback;
}

function renderShape(el, selectedId) {
  const b = {
    x: safeNum(el.x, 24),
    y: safeNum(el.y, 24),
    w: Math.max(40, safeNum(el.width, 160)),
    h: Math.max(32, safeNum(el.height, 56))
  };
  const fill = safeColor(el.backgroundColor, 'var(--card)');
  const stroke = safeColor(el.strokeColor, 'var(--ink)');
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  let geom =
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  if (el.type === 'ellipse') {
    geom =
      `<ellipse cx="${cx}" cy="${cy}" rx="${b.w / 2}" ry="${b.h / 2}" ` +
      `fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  } else if (el.type === 'diamond') {
    const pts = `${cx},${b.y} ${b.x + b.w},${cy} ${cx},${b.y + b.h} ${b.x},${cy}`;
    geom =
      `<polygon points="${pts}" fill="${fill}" ` +
      `stroke="${stroke}" stroke-width="1.5"/>`;
  }
  const sel = selectedId === el.id ? ' is-selected' : '';
  return (
    `<g class="wb-node${sel}" data-wb-el="${escapeHtml(el.id || '')}">` +
    `${geom}<text x="${cx}" y="${cy + 4}" text-anchor="middle" ` +
    `font-size="12.5" font-family="var(--sans)" fill="var(--ink)">` +
    `${escapeHtml(el.label || '')}</text></g>`
  );
}

function renderArrow(el, markerId) {
  const x1 = safeNum(el.x, 0);
  const y1 = safeNum(el.y, 0);
  const pts =
    Array.isArray(el.points) && el.points.length >= 2
      ? el.points
      : [[0, 0], [80, 0]];
  const poly = pts
    .map((p) => `${x1 + safeNum(p?.[0])},${y1 + safeNum(p?.[1])}`)
    .join(' ');
  const end = pts[pts.length - 1] || [80, 0];
  const mx = (x1 + x1 + safeNum(end[0])) / 2;
  const my = (y1 + y1 + safeNum(end[1])) / 2 - 6;
  const stroke = safeColor(el.strokeColor, 'var(--ink-2)');
  const lblW = el.label ? Math.max(36, el.label.length * 9 + 14) : 0;
  const lbl = el.label
    ? `<rect x="${mx - lblW / 2}" y="${my - 11}" width="${lblW}" height="16" ` +
      `rx="4" fill="var(--paper)" fill-opacity="0.92"/>` +
      `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" ` +
      `font-family="var(--mono)" fill="var(--ink-2)">` +
      `${escapeHtml(el.label)}</text>`
    : '';
  return (
    `<g class="wb-edge"><polyline points="${poly}" fill="none" ` +
    `stroke="${stroke}" stroke-width="1.5" ` +
    `marker-end="url(#${markerId})"/>${lbl}</g>`
  );
}

function renderRenameOverlay(blk, renameTarget) {
  if (!renameTarget || renameTarget.blockId !== blk.id) {
    return '';
  }
  const bid = escapeHtml(blk.id);
  const nid = escapeHtml(renameTarget.nodeId);
  return (
    `<form class="wb-rename-overlay" data-wb-rename-form="${bid}" ` +
    `data-wb-node-id="${nid}"><input type="text" name="label" ` +
    `value="${escapeHtml(renameTarget.label || '')}" placeholder="输入节点名称...">` +
    `<button type="submit" class="primary-btn">保存</button>` +
    `<button type="button" class="mini-btn" data-wb-cancel-rename>取消</button></form>`
  );
}

function computeBoardBounds(shapes) {
  return {
    maxX: Math.max(
      760,
      ...shapes.map((s) => safeNum(s.x) + safeNum(s.width, 160) + 60)
    ),
    maxY: Math.max(
      260,
      ...shapes.map((s) => safeNum(s.y) + safeNum(s.height, 56) + 60)
    )
  };
}

function renderBoardBar({ bid, title, count, selId }) {
  const delBtn = selId
    ? `<button type="button" class="mini-btn accent" data-wb-del="${bid}" data-node="${escapeHtml(selId)}">删节点</button>`
    : '';
  return `<div class="canvas-bar no-print">
    <span class="canvas-title">${ICONS.board} ${escapeHtml(title)}</span>
    <span class="canvas-meta">WHITEBOARD · ${count} 节点</span>
    <div class="canvas-actions">
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="rectangle">+ 节点</button>
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="diamond">+ 决策</button>
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="ellipse">+ 椭圆</button>
      ${delBtn}
      <button type="button" class="mini-btn" data-cycle-width="${bid}">画幅</button>
      <button type="button" class="mini-btn" data-wb-export="${bid}">JSON</button>
      <button type="button" class="mini-btn" data-toggle-full="${bid}" aria-label="全屏">${ICONS.expand}</button>
    </div>
  </div>`;
}

export function renderWhiteboardBlock(
  blk,
  { isFull, selectedNode = null, renameTarget = null }
) {
  const scene = parseBoardScene(blk.content);
  const title = blk.props?.title || scene.title || '自由白板';
  const bid = escapeHtml(blk.id);
  const markerId = `wb-arr-${String(blk.id || 'x').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const shapes = scene.elements.filter((e) => e.type !== 'arrow');
  const arrows = scene.elements.filter((e) => e.type === 'arrow');
  const selId = selectedNode?.blockId === blk.id ? selectedNode.nodeId : null;
  const bounds = computeBoardBounds(shapes);
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  return `
<figure class="blk-board-card width-${safeWidth(blk.width, 'wide')}${isFull ? ' is-fullscreen' : ''}" data-block-id="${bid}">
  ${renderBoardBar({ bid, title, count: shapes.length, selId })}
  <div class="wb-stage" data-wb-stage="${bid}">
    ${renderRenameOverlay(blk, renameTarget)}
    <svg class="wb-svg" viewBox="0 0 ${bounds.maxX} ${bounds.maxY}" role="img" aria-label="${escapeHtml(title)}">
      <defs>
        <marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 2 L 8 5 L 1 8 z" fill="var(--ink-2)"/>
        </marker>
      </defs>
      ${arrows.map((a) => renderArrow(a, markerId)).join('')}
      ${shapes.map((s) => renderShape(s, selId)).join('')}
    </svg>
  </div>
  ${cap}
</figure>`;
}

function scaleDeltaToSvg(svg, dx, dy) {
  if (!svg) {
    return { dx, dy };
  }
  if (typeof svg.getScreenCTM === 'function') {
    const ctm = svg.getScreenCTM();
    if (ctm && ctm.a && ctm.d) {
      return { dx: dx / ctm.a, dy: dy / ctm.d };
    }
  }
  const rect = svg.getBoundingClientRect();
  const vb = svg.viewBox?.baseVal;
  if (rect.width > 0 && rect.height > 0 && vb && vb.width > 0) {
    return {
      dx: (dx * vb.width) / rect.width,
      dy: (dy * vb.height) / rect.height
    };
  }
  return { dx, dy };
}

function openInlineRename(ev, store) {
  const nodeEl = ev.target.closest('.wb-node');
  const stage = ev.target.closest('[data-wb-stage]');
  if (!nodeEl || !stage) {
    return;
  }
  const blk = (store.activeNote()?.blocks || []).find(
    (b) => b.id === stage.dataset.wbStage
  );
  if (!blk) {
    return;
  }
  const scene = parseBoardScene(blk.content);
  const node = scene.elements.find((e) => e.id === nodeEl.dataset.wbEl);
  store.ui.wbRenameTarget = {
    blockId: blk.id,
    nodeId: nodeEl.dataset.wbEl,
    label: node?.label || ''
  };
  store.emitUi();
}

function finishWhiteboardDrag(active, ev, store) {
  active.nodeEl.removeAttribute('transform');
  const rawDx = ev.clientX - active.x;
  const rawDy = ev.clientY - active.y;
  if (Math.hypot(rawDx, rawDy) < 4) {
    store.ui.selectedWbNode = {
      blockId: active.blockId,
      nodeId: active.nodeId
    };
    store.emitUi();
    return;
  }
  const { dx, dy } = scaleDeltaToSvg(active.svg, rawDx, rawDy);
  const blk = (store.activeNote()?.blocks || []).find(
    (b) => b.id === active.blockId
  );
  if (blk) {
    const next = moveWhiteboardNode(blk.content, active.nodeId, dx, dy);
    store.updateBlock(active.blockId, { content: next }, '调整白板节点');
  }
}

export function bindWhiteboardDrag(root, store) {
  let dragState = null;
  root.addEventListener('dblclick', (ev) => openInlineRename(ev, store));
  root.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) {
      return;
    }
    const nodeEl = ev.target.closest('.wb-node');
    const stage = ev.target.closest('[data-wb-stage]');
    if (!nodeEl || !stage) {
      return;
    }
    dragState = {
      pointerId: ev.pointerId,
      blockId: stage.dataset.wbStage,
      nodeId: nodeEl.dataset.wbEl,
      nodeEl,
      svg: stage.querySelector('svg'),
      x: ev.clientX,
      y: ev.clientY
    };
  });
  window.addEventListener('pointermove', (ev) => {
    if (!dragState || ev.pointerId !== dragState.pointerId) {
      return;
    }
    const { dx, dy } = scaleDeltaToSvg(
      dragState.svg,
      ev.clientX - dragState.x,
      ev.clientY - dragState.y
    );
    dragState.nodeEl.setAttribute('transform', `translate(${dx}, ${dy})`);
  });
  window.addEventListener('pointercancel', () => {
    dragState?.nodeEl?.removeAttribute('transform');
    dragState = null;
  });
  window.addEventListener('pointerup', (ev) => {
    if (!dragState || ev.pointerId !== dragState.pointerId) {
      return;
    }
    const active = dragState;
    dragState = null;
    finishWhiteboardDrag(active, ev, store);
  });
}
