import { uid } from './blocks.js';

export function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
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

const SHAPE_TONES = Object.freeze({
  diamond: { bg: 'var(--vermilion-wash)', stroke: 'var(--vermilion)' },
  ellipse: { bg: 'var(--pine-wash)', stroke: 'var(--pine)' }
});
const DEFAULT_TONE = Object.freeze({ bg: 'var(--card)', stroke: 'var(--ink)' });

export function addWhiteboardNode(rawContent, shape = 'rectangle') {
  const scene = parseBoardScene(rawContent);
  const shapes = scene.elements.filter((e) => e.type !== 'arrow');
  const idx = shapes.length;
  const labelMap = { diamond: '条件判断', ellipse: '起止节点' };
  const tone = SHAPE_TONES[shape] || DEFAULT_TONE;
  scene.elements.push({
    id: uid('node'),
    type: shape,
    x: 48 + (idx % 3) * 230,
    y: 44 + Math.floor(idx / 3) * 110,
    width: 176,
    height: 58,
    label: labelMap[shape] || `节点 ${idx + 1}`,
    backgroundColor: tone.bg,
    strokeColor: tone.stroke
  });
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

export function deleteWhiteboardNode(rawContent, nodeId) {
  const scene = parseBoardScene(rawContent);
  const before = scene.elements.length;
  scene.elements = scene.elements.filter(
    (e) => e.id !== nodeId && e.fromId !== nodeId && e.toId !== nodeId
  );
  return scene.elements.length === before ? rawContent : JSON.stringify(scene);
}

function nodeBox(el) {
  return {
    x: safeNum(el.x, 24),
    y: safeNum(el.y, 24),
    w: Math.max(40, safeNum(el.width, 160)),
    h: Math.max(32, safeNum(el.height, 56))
  };
}

function routedEdge(edge, srcEl, dstEl) {
  const s = nodeBox(srcEl);
  const d = nodeBox(dstEl);
  const dx = d.x + d.w / 2 - (s.x + s.w / 2);
  const dy = d.y + d.h / 2 - (s.y + s.h / 2);
  if (Math.abs(dy) > Math.abs(dx)) {
    const down = dy >= 0;
    const x = s.x + s.w / 2;
    const y = down ? s.y + s.h : s.y;
    const tx = d.x + d.w / 2;
    const ty = down ? d.y : d.y + d.h;
    return { ...edge, x, y, points: [[0, 0], [tx - x, ty - y]] };
  }
  const right = dx >= 0;
  const x = right ? s.x + s.w : s.x;
  const y = s.y + s.h / 2;
  const tx = right ? d.x : d.x + d.w;
  const ty = d.y + d.h / 2;
  return { ...edge, x, y, points: [[0, 0], [tx - x, ty - y]] };
}

export function connectWhiteboardNodes(rawContent, fromId, toId, label = '') {
  if (!fromId || !toId || fromId === toId) {
    return rawContent;
  }
  const scene = parseBoardScene(rawContent);
  const src = scene.elements.find((e) => e.id === fromId && e.type !== 'arrow');
  const dst = scene.elements.find((e) => e.id === toId && e.type !== 'arrow');
  if (!src || !dst) {
    return rawContent;
  }
  const edge = routedEdge(
    {
      id: uid('edge'),
      type: 'arrow',
      fromId,
      toId,
      label: String(label || ''),
      strokeColor: 'var(--ink-2)'
    },
    src,
    dst
  );
  scene.elements.push(edge);
  return JSON.stringify(scene);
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
