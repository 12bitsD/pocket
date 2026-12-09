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

export function nodeBox(el = {}) {
  return {
    x: safeNum(el.x, 24),
    y: safeNum(el.y, 24),
    w: Math.max(40, safeNum(el.width, 160)),
    h: Math.max(32, safeNum(el.height, 56))
  };
}

export function computeEdgeAnchors(s, d) {
  const scx = s.x + s.w / 2;
  const scy = s.y + s.h / 2;
  const dcx = d.x + d.w / 2;
  const dcy = d.y + d.h / 2;
  if (Math.abs(dcy - scy) > Math.abs(dcx - scx)) {
    const down = dcy >= scy;
    return {
      x1: scx,
      y1: down ? s.y + s.h : s.y,
      x2: dcx,
      y2: down ? d.y : d.y + d.h
    };
  }
  const right = dcx >= scx;
  return {
    x1: right ? s.x + s.w : s.x,
    y1: scy,
    x2: right ? d.x : d.x + d.w,
    y2: dcy
  };
}

export function computeEdgeGeometry(srcBox, dstBox) {
  const { x1, y1, x2, y2 } = computeEdgeAnchors(srcBox, dstBox);
  return {
    x: x1,
    y: y1,
    points: [[0, 0], [x2 - x1, y2 - y1]],
    poly: `${x1},${y1} ${x2},${y2}`,
    mx: (x1 + x2) / 2,
    my: (y1 + y2) / 2 - 6
  };
}

function routedEdge(edge, srcEl, dstEl) {
  const geom = computeEdgeGeometry(nodeBox(srcEl), nodeBox(dstEl));
  return { ...edge, x: geom.x, y: geom.y, points: geom.points };
}

export function connectWhiteboardNodes(rawContent, fromId, toId, label = '') {
  if (!fromId || !toId || fromId === toId) {
    return rawContent;
  }
  const scene = parseBoardScene(rawContent);
  const src = scene.elements.find((e) => e.id === fromId && e.type !== 'arrow');
  const dst = scene.elements.find((e) => e.id === toId && e.type !== 'arrow');
  const dup = scene.elements.some(
    (e) => e.type === 'arrow' && e.fromId === fromId && e.toId === toId
  );
  if (!src || !dst || dup) {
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

export function clampBoardCoord(val) {
  return Math.max(12, Math.round(val));
}

export function moveWhiteboardNode(rawContent, nodeId, dx, dy) {
  const scene = parseBoardScene(rawContent);
  const target = scene.elements.find((e) => e.id === nodeId);
  if (!target) {
    return rawContent;
  }
  target.x = clampBoardCoord(safeNum(target.x) + dx);
  target.y = clampBoardCoord(safeNum(target.y) + dy);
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

const MIN_VIEW_W = 280;
const MAX_VIEW_W = 2800;

export function zoomBoardView(vb, factor, focus = { x: 0.5, y: 0.5 }) {
  const width = Math.min(MAX_VIEW_W, Math.max(MIN_VIEW_W, vb.width * factor));
  const scale = width / vb.width;
  const height = vb.height * scale;
  return {
    x: Math.round(vb.x + (vb.width - width) * focus.x),
    y: Math.round(vb.y + (vb.height - height) * focus.y),
    width: Math.round(width),
    height: Math.round(height)
  };
}

export function fitBoardView(shapes, base) {
  if (!shapes.length) {
    return { x: 0, y: 0, width: base.width, height: base.height };
  }
  const boxes = shapes.map(nodeBox);
  const minX = Math.max(0, Math.min(...boxes.map((b) => b.x)) - 48);
  const minY = Math.max(0, Math.min(...boxes.map((b) => b.y)) - 40);
  const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + 48;
  const maxY = Math.max(...boxes.map((b) => b.y + b.h)) + 40;
  const width = Math.max(360, maxX - minX);
  return {
    x: minX,
    y: minY,
    width,
    height: Math.max(240, Math.round(maxY - minY))
  };
}
