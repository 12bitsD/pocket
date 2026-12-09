import { escapeHtml, safeWidth } from '../domain/blocks.js';
import {
  addWhiteboardNode,
  connectWhiteboardNodes,
  deleteWhiteboardNode,
  moveWhiteboardNode,
  nodeBox,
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

function shapeGeometry(el, b, fill, stroke) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  if (el.type === 'ellipse') {
    return (
      `<ellipse cx="${cx}" cy="${cy}" rx="${b.w / 2}" ry="${b.h / 2}" ` +
      `fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`
    );
  }
  if (el.type === 'diamond') {
    const pts = `${cx},${b.y} ${b.x + b.w},${cy} ${cx},${b.y + b.h} ${b.x},${cy}`;
    return (
      `<polygon points="${pts}" fill="${fill}" ` +
      `stroke="${stroke}" stroke-width="1.5"/>`
    );
  }
  return (
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`
  );
}

function renderShape(el, selId, connId) {
  const b = nodeBox(el);
  const fill = safeColor(el.backgroundColor, 'var(--card)');
  const stroke = safeColor(el.strokeColor, 'var(--ink)');
  const geom = shapeGeometry(el, b, fill, stroke);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const sel = selId === el.id ? ' is-selected' : '';
  const conn = connId === el.id ? ' is-connect-source' : '';
  return (
    `<g class="wb-node${sel}${conn}" data-wb-el="${escapeHtml(el.id || '')}">` +
    `${geom}<text x="${cx}" y="${cy + 4}" text-anchor="middle" ` +
    `font-size="12.5" font-family="var(--sans)" fill="var(--ink)">` +
    `${escapeHtml(el.label || '')}</text></g>`
  );
}

function renderEdgeLabel(el, mx, my) {
  if (!el.label) {
    return '';
  }
  const lblW = Math.max(36, el.label.length * 9 + 14);
  return (
    `<g class="wb-edge-label" transform="translate(${mx}, ${my})">` +
    `<rect x="${-lblW / 2}" y="-11" width="${lblW}" height="16" ` +
    `rx="4" fill="var(--paper)" fill-opacity="0.92"/>` +
    `<text x="0" y="0" text-anchor="middle" font-size="10.5" ` +
    `font-family="var(--mono)" fill="var(--ink-2)">` +
    `${escapeHtml(el.label)}</text></g>`
  );
}

function arrowPolyline(el) {
  const x1 = safeNum(el.x, 0);
  const y1 = safeNum(el.y, 0);
  const pts =
    Array.isArray(el.points) && el.points.length >= 2
      ? el.points
      : [[0, 0], [80, 0]];
  const end = pts[pts.length - 1] || [80, 0];
  const poly = pts
    .map((p) => `${x1 + safeNum(p?.[0])},${y1 + safeNum(p?.[1])}`)
    .join(' ');
  const mx = x1 + safeNum(end[0]) / 2;
  const my = y1 + safeNum(end[1]) / 2 - 6;
  return { poly, mx, my };
}

function renderArrow(el, markerId) {
  const { poly, mx, my } = arrowPolyline(el);
  const stroke = safeColor(el.strokeColor, 'var(--ink-2)');
  const id = escapeHtml(el.id || '');
  const from = escapeHtml(el.fromId || '');
  const to = escapeHtml(el.toId || '');
  return (
    `<g class="wb-edge" data-wb-edge="${id}" data-wb-from="${from}" ` +
    `data-wb-to="${to}"><polyline points="${poly}" fill="none" ` +
    `stroke="${stroke}" stroke-width="1.5" ` +
    `marker-end="url(#${markerId})"/>${renderEdgeLabel(el, mx, my)}</g>`
  );
}

export function wbRenameFormHtml(blockId, nodeId, label = '') {
  const bid = escapeHtml(blockId);
  const nid = escapeHtml(nodeId);
  return (
    `<form class="wb-rename-overlay" data-wb-rename-form="${bid}" ` +
    `data-wb-node-id="${nid}"><input type="text" name="label" ` +
    `value="${escapeHtml(label)}" placeholder="输入节点名称..." ` +
    `aria-label="节点名称"><button type="submit" class="primary-btn">保存</button>` +
    `<button type="button" class="mini-btn" data-wb-cancel-rename>取消</button></form>`
  );
}

function renderRenameOverlay(blk, renameTarget) {
  if (!renameTarget || renameTarget.blockId !== blk.id) {
    return '';
  }
  return wbRenameFormHtml(
    blk.id,
    renameTarget.nodeId,
    renameTarget.label || ''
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

function renderZoomControls(bid) {
  return (
    `<span class="wb-zoom-group" role="group" aria-label="画布缩放">` +
    `<button type="button" class="mini-btn" data-wb-zoom="${bid}" ` +
    `data-dir="out" aria-label="缩小">−</button>` +
    `<button type="button" class="mini-btn wb-zoom-fit" ` +
    `data-wb-zoom="${bid}" data-dir="fit" title="点击适应画布">` +
    `<span class="wb-zoom-label">100%</span></button>` +
    `<button type="button" class="mini-btn" data-wb-zoom="${bid}" ` +
    `data-dir="in" aria-label="放大">+</button></span>`
  );
}

function renderBoardBar({ bid, title, count, selId, connecting }) {
  const delHidden = selId ? '' : ' hidden';
  const pressed = connecting ? 'true' : 'false';
  const connCls = connecting ? 'mini-btn accent' : 'mini-btn';
  return `<div class="canvas-bar no-print">
    <span class="canvas-title">${ICONS.board} ${escapeHtml(title)}</span>
    <span class="canvas-meta" data-wb-meta>白板 · ${count} 节点</span>
    <div class="canvas-actions">
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="rectangle">+ 节点</button>
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="diamond">+ 决策</button>
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="ellipse">+ 椭圆</button>
      <button type="button" class="${connCls}" data-wb-connect="${bid}" aria-pressed="${pressed}">连线</button>
      <button type="button" class="mini-btn" data-wb-rename="${bid}" data-node="${escapeHtml(selId || '')}"${delHidden}>改名</button>
      <button type="button" class="mini-btn accent" data-wb-del="${bid}" data-node="${escapeHtml(selId || '')}"${delHidden}>删节点</button>
      ${renderZoomControls(bid)}
      <button type="button" class="mini-btn wb-secondary" data-cycle-width="${bid}">画幅</button>
      <button type="button" class="mini-btn wb-secondary" data-wb-export="${bid}">JSON</button>
      <button type="button" class="mini-btn" data-toggle-full="${bid}" aria-label="全屏">${ICONS.expand}</button>
    </div>
  </div>`;
}

function renderBoardSvg({ blk, title, bounds, arrows, shapes, selId, connId }) {
  const safeId = String(blk.id || 'x').replace(/[^a-zA-Z0-9_-]/g, '_');
  const markerId = `wb-arr-${safeId}`;
  const label = escapeHtml(title);
  const edgeSvg = arrows.map((a) => renderArrow(a, markerId)).join('');
  const nodeSvg = shapes.map((s) => renderShape(s, selId, connId)).join('');
  return `<svg class="wb-svg" viewBox="0 0 ${bounds.maxX} ${bounds.maxY}" data-wb-base-w="${bounds.maxX}" data-wb-base-h="${bounds.maxY}" preserveAspectRatio="xMidYMin meet" role="img" aria-label="${label}">
      <defs>
        <marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 2 L 8 5 L 1 8 z" fill="var(--ink-2)"/>
        </marker>
      </defs>
      ${edgeSvg}
      ${nodeSvg}
    </svg>`;
}

function boardViewModel(blk, { selectedNode, connect }) {
  const scene = parseBoardScene(blk.content);
  const shapes = scene.elements.filter((e) => e.type !== 'arrow');
  const sameSel = selectedNode?.blockId === blk.id;
  const connecting = connect?.blockId === blk.id;
  return {
    title: blk.props?.title || scene.title || '自由白板',
    shapes,
    arrows: scene.elements.filter((e) => e.type === 'arrow'),
    selId: sameSel ? selectedNode.nodeId : null,
    connecting,
    connId: connecting ? connect.sourceId : null,
    bounds: computeBoardBounds(shapes)
  };
}

export function renderWhiteboardBlock(
  blk,
  { isFull, selectedNode = null, renameTarget = null, connect = null }
) {
  const vm = boardViewModel(blk, { selectedNode, connect });
  const bid = escapeHtml(blk.id);
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  const bar = renderBoardBar({ bid, ...vm, count: vm.shapes.length });
  const svg = renderBoardSvg({ blk, ...vm });
  const stageCls = vm.connecting ? ' is-connecting' : '';
  const hintHidden = vm.connecting ? '' : ' hidden';
  return `
<figure class="blk-board-card width-${safeWidth(blk.width, 'wide')}${isFull ? ' is-fullscreen' : ''}" data-block-id="${bid}">
  ${bar}
  <div class="wb-stage${stageCls}" data-wb-stage="${bid}">
    <div class="wb-connect-hint" data-wb-hint${hintHidden}>依次点击两个节点完成连线 · Esc 取消</div>
    ${renderRenameOverlay(blk, renameTarget)}
    ${svg}
  </div>
  ${cap}
</figure>`;
}
