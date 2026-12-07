import { escapeHtml, uid } from '../domain/blocks.js';
import { ICONS } from './icons.js';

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
  const fill = el.backgroundColor || 'var(--card)';
  const stroke = el.strokeColor || 'var(--ink)';
  const label = escapeHtml(el.label || '');
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  let geom = `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  if (el.type === 'ellipse') {
    geom = `<ellipse cx="${cx}" cy="${cy}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  } else if (el.type === 'diamond') {
    const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
    geom = `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  }
  return (
    `<g class="wb-node" data-wb-el="${el.id}">` +
    `${geom}` +
    `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12.5" font-family="var(--sans)" fill="#1a1917">${label}</text>` +
    `</g>`
  );
}

function renderArrow(el) {
  const pts = el.points || [[0, 0], [80, 0]];
  const end = pts[pts.length - 1];
  const x2 = el.x + end[0];
  const y2 = el.y + end[1];
  const mx = (el.x + x2) / 2;
  const my = (el.y + y2) / 2 - 6;
  const lbl = el.label
    ? `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" font-family="var(--mono)" fill="var(--ink-3)">${escapeHtml(el.label)}</text>`
    : '';
  return (
    `<g class="wb-edge">` +
    `<line x1="${el.x}" y1="${el.y}" x2="${x2}" y2="${y2}" stroke="${el.strokeColor || '#59544c'}" stroke-width="1.5" marker-end="url(#wb-arr)"/>` +
    `${lbl}</g>`
  );
}

export function renderWhiteboardBlock(blk, { isFull }) {
  const scene = parseBoardScene(blk.content);
  const title = blk.props?.title || scene.title || '自由白板';
  const width = blk.width || 'wide';
  const shapes = scene.elements.filter((e) => e.type !== 'arrow');
  const arrows = scene.elements.filter((e) => e.type === 'arrow');
  const maxX = Math.max(760, ...shapes.map((s) => s.x + s.width + 60));
  const maxY = Math.max(260, ...shapes.map((s) => s.y + s.height + 60));
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  return `
<figure class="blk-board-card width-${width}${isFull ? ' is-fullscreen' : ''}" data-block-id="${blk.id}">
  <div class="canvas-bar no-print">
    <span class="canvas-title">${ICONS.board} ${escapeHtml(title)}</span>
    <span class="canvas-meta">WHITEBOARD · ${shapes.length} 节点</span>
    <div class="canvas-actions">
      <button type="button" class="mini-btn" data-wb-add="${blk.id}" data-shape="rectangle">+ 节点</button>
      <button type="button" class="mini-btn" data-wb-add="${blk.id}" data-shape="diamond">+ 决策</button>
      <button type="button" class="mini-btn" data-wb-export="${blk.id}">JSON</button>
      <button type="button" class="mini-btn" data-toggle-full="${blk.id}">${ICONS.expand}</button>
    </div>
  </div>
  <div class="wb-stage" data-wb-stage="${blk.id}">
    <svg class="wb-svg" viewBox="0 0 ${maxX} ${maxY}">
      <defs>
        <marker id="wb-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 2 L 8 5 L 1 8 z" fill="#59544c"/>
        </marker>
      </defs>
      ${arrows.map(renderArrow).join('')}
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
    backgroundColor: shape === 'diamond' ? '#f9e6e1' : '#fdfcf9',
    strokeColor: shape === 'diamond' ? '#c44326' : '#1a1917'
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

export function moveWhiteboardNode(rawContent, nodeId, dx, dy) {
  const scene = parseBoardScene(rawContent);
  const target = scene.elements.find((e) => e.id === nodeId);
  if (!target) {
    return rawContent;
  }
  target.x = Math.max(12, Math.round(target.x + dx));
  target.y = Math.max(12, Math.round(target.y + dy));
  for (const edge of scene.elements) {
    if (edge.type !== 'arrow') {
      continue;
    }
    const src = scene.elements.find((e) => e.id === edge.fromId);
    const dst = scene.elements.find((e) => e.id === edge.toId);
    if (src && dst) {
      edge.x = src.x + src.width;
      edge.y = src.y + src.height / 2;
      edge.points = [[0, 0], [dst.x - edge.x, dst.y + dst.height / 2 - edge.y]];
    }
  }
  return JSON.stringify(scene);
}
