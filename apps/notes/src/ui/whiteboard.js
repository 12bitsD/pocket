import { escapeHtml, safeWidth, uid } from '../domain/blocks.js';
import { ICONS } from './icons.js';

const COLOR_RE = /^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\))$/i;

function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeColor(val, fallback) {
  const s = String(val ?? '').trim();
  return COLOR_RE.test(s) ? s : fallback;
}

export function parseBoardScene(rawContent) {
  const fallback = {
    type: 'pocket-whiteboard',
    version: 1,
    title: '自由白板',
    elements: []
  };
  try {
    const parsed = JSON.parse(rawContent || '{}');
    return parsed && Array.isArray(parsed.elements) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function renderShape(el) {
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
  return (
    `<g class="wb-node" data-wb-el="${escapeHtml(el.id || '')}">${geom}` +
    `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12.5" ` +
    `font-family="var(--sans)" fill="var(--ink)">` +
    `${escapeHtml(el.label || '')}</text></g>`
  );
}

function renderArrow(el, markerId) {
  const x1 = safeNum(el.x, 0);
  const y1 = safeNum(el.y, 0);
  const pts =
    Array.isArray(el.points) && el.points.length
      ? el.points
      : [[0, 0], [80, 0]];
  const last = pts[pts.length - 1];
  const end = Array.isArray(last) ? last : [80, 0];
  const x2 = x1 + safeNum(end[0], 0);
  const y2 = y1 + safeNum(end[1], 0);
  const stroke = safeColor(el.strokeColor, 'var(--ink-2)');
  const lbl = el.label
    ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 6}" ` +
      `text-anchor="middle" font-size="10.5" ` +
      `font-family="var(--mono)" fill="var(--ink-3)">` +
      `${escapeHtml(el.label)}</text>`
    : '';
  return (
    `<g class="wb-edge">` +
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ` +
    `stroke="${stroke}" stroke-width="1.5" ` +
    `marker-end="url(#${markerId})"/>${lbl}</g>`
  );
}

export function renderWhiteboardBlock(blk, { isFull }) {
  const scene = parseBoardScene(blk.content);
  const title = blk.props?.title || scene.title || '自由白板';
  const width = safeWidth(blk.width, 'wide');
  const bid = escapeHtml(blk.id);
  const markerId = `wb-arr-${String(blk.id || 'x').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const shapes = scene.elements.filter((e) => e.type !== 'arrow');
  const arrows = scene.elements.filter((e) => e.type === 'arrow');
  const maxX = Math.max(
    760,
    ...shapes.map((s) => safeNum(s.x) + safeNum(s.width, 160) + 60)
  );
  const maxY = Math.max(
    260,
    ...shapes.map((s) => safeNum(s.y) + safeNum(s.height, 56) + 60)
  );
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  return `
<figure class="blk-board-card width-${width}${isFull ? ' is-fullscreen' : ''}" data-block-id="${bid}">
  <div class="canvas-bar no-print">
    <span class="canvas-title">${ICONS.board} ${escapeHtml(title)}</span>
    <span class="canvas-meta">WHITEBOARD · ${shapes.length} 节点</span>
    <div class="canvas-actions">
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="rectangle">+ 节点</button>
      <button type="button" class="mini-btn" data-wb-add="${bid}" data-shape="diamond">+ 决策</button>
      <button type="button" class="mini-btn" data-wb-export="${bid}">JSON</button>
      <button type="button" class="mini-btn" data-toggle-full="${bid}">${ICONS.expand}</button>
    </div>
  </div>
  <div class="wb-stage" data-wb-stage="${bid}">
    <svg class="wb-svg" viewBox="0 0 ${maxX} ${maxY}">
      <defs>
        <marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 2 L 8 5 L 1 8 z" fill="var(--ink-2)"/>
        </marker>
      </defs>
      ${arrows.map((a) => renderArrow(a, markerId)).join('')}
      ${shapes.map(renderShape).join('')}
    </svg>
  </div>
  ${cap}
</figure>`;
}

export function addWhiteboardNode(rawContent, shape = 'rectangle') {
  const scene = parseBoardScene(rawContent);
  const shapes = scene.elements.filter((e) => e.type !== 'arrow');
  const idx = shapes.length;
  const node = {
    id: uid('node'),
    type: shape,
    x: 48 + (idx % 3) * 230,
    y: 44 + Math.floor(idx / 3) * 110,
    width: 176,
    height: 58,
    label: shape === 'diamond' ? '条件判断' : `节点 ${idx + 1}`,
    backgroundColor:
      shape === 'diamond' ? 'var(--vermilion-wash)' : 'var(--card)',
    strokeColor: shape === 'diamond' ? 'var(--vermilion)' : 'var(--ink)'
  };
  scene.elements.push(node);
  return JSON.stringify(scene);
}

export function renameWhiteboardNode(rawContent, nodeId, newLabel) {
  const scene = parseBoardScene(rawContent);
  const target = scene.elements.find((e) => e.id === nodeId);
  if (!target || !String(newLabel || '').trim()) {
    return rawContent;
  }
  target.label = String(newLabel).trim();
  return JSON.stringify(scene);
}

function routedEdge(edge, src, dst) {
  const dx = dst.x + dst.width / 2 - (src.x + src.width / 2);
  const dy = dst.y + dst.height / 2 - (src.y + src.height / 2);
  if (Math.abs(dy) > Math.abs(dx)) {
    const down = dy >= 0;
    const x = src.x + src.width / 2;
    const y = down ? src.y + src.height : src.y;
    const tx = dst.x + dst.width / 2;
    const ty = down ? dst.y : dst.y + dst.height;
    return { ...edge, x, y, points: [[0, 0], [tx - x, ty - y]] };
  }
  const right = dx >= 0;
  const x = right ? src.x + src.width : src.x;
  const y = src.y + src.height / 2;
  const tx = right ? dst.x : dst.x + dst.width;
  const ty = dst.y + dst.height / 2;
  return { ...edge, x, y, points: [[0, 0], [tx - x, ty - y]] };
}

export function moveWhiteboardNode(rawContent, nodeId, dx, dy) {
  const scene = parseBoardScene(rawContent);
  const target = scene.elements.find((e) => e.id === nodeId);
  if (!target) {
    return rawContent;
  }
  target.x = Math.max(12, Math.round(safeNum(target.x) + dx));
  target.y = Math.max(12, Math.round(safeNum(target.y) + dy));
  scene.elements = scene.elements.map((el) => {
    if (el.type !== 'arrow') {
      return el;
    }
    const src = scene.elements.find((e) => e.id === el.fromId);
    const dst = scene.elements.find((e) => e.id === el.toId);
    return src && dst ? routedEdge(el, src, dst) : el;
  });
  return JSON.stringify(scene);
}

function handleWhiteboardRename(ev, store) {
  const nodeEl = ev.target.closest('.wb-node');
  const stage = ev.target.closest('[data-wb-stage]');
  if (!nodeEl || !stage) {
    return;
  }
  const label = globalThis.prompt?.('修改白板节点名称：');
  const blk = (store.activeNote()?.blocks || []).find(
    (b) => b.id === stage.dataset.wbStage
  );
  if (blk && label) {
    const next = renameWhiteboardNode(blk.content, nodeEl.dataset.wbEl, label);
    store.updateBlock(blk.id, { content: next }, '编辑白板节点');
  }
}

function scaleDeltaToSvg(svg, dx, dy) {
  if (!svg) {
    return { dx, dy };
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

function finishWhiteboardDrag(active, ev, store) {
  const rawDx = ev.clientX - active.x;
  const rawDy = ev.clientY - active.y;
  if (Math.hypot(rawDx, rawDy) < 4) {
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
  root.addEventListener('dblclick', (ev) => handleWhiteboardRename(ev, store));
  root.addEventListener('pointerdown', (ev) => {
    const nodeEl = ev.target.closest('.wb-node');
    const stage = ev.target.closest('[data-wb-stage]');
    if (!nodeEl || !stage) {
      return;
    }
    dragState = {
      blockId: stage.dataset.wbStage,
      nodeId: nodeEl.dataset.wbEl,
      svg: stage.querySelector('svg'),
      x: ev.clientX,
      y: ev.clientY
    };
  });
  window.addEventListener('pointercancel', () => {
    dragState = null;
  });
  window.addEventListener('pointerup', (ev) => {
    if (!dragState) {
      return;
    }
    const active = dragState;
    dragState = null;
    finishWhiteboardDrag(active, ev, store);
  });
}
