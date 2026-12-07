import { escapeHtml, renderLatexHtml } from './blocks.js';
import { estimateWidth, layoutDag } from './dag-layout.js';

export { renderLatexHtml };

const MAX_NODES = 120;
const MAX_EDGES = 300;
const ARROW_SPLIT_RE = /\s*(?:-->|==>|-\.->|---)\s*/;
const LABELLED_ARROW_RE =
  /^(.+?)\s*--\s*([^->]+?)\s*(?:-->|==>|-\.->)\s*(.+)$/;
const NODE_SPEC_RE = new RegExp(
  '^(?:\\|([^|]+)\\|\\s*)?([A-Za-z0-9_-]+)' +
    '(?:\\(\\(\\s*([^)]+?)\\s*\\)\\)|\\(\\[\\s*([^\\]]+?)\\s*\\]\\)|' +
    '\\[\\(\\s*([^)]+?)\\s*\\)\\]|\\{\\s*([^}]+?)\\s*\\}|' +
    '\\(\\s*([^)]+?)\\s*\\)|\\[\\s*([^\\]]+?)\\s*\\])?$'
);

function hashMarkerId(text) {
  let acc = 5381;
  for (let i = 0; i < text.length; i += 1) {
    acc = ((acc << 5) + acc + text.charCodeAt(i)) >>> 0;
  }
  return `pk-arr-${acc.toString(36)}`;
}

function cleanLabel(raw) {
  return String(raw || '').trim().replace(/^["']|["']$/g, '');
}

const SHAPE_MATCH_INDEXES = Object.freeze([
  [3, 'circle'],
  [4, 'stadium'],
  [5, 'cylinder'],
  [6, 'diamond'],
  [7, 'round']
]);

function detectShape(match) {
  for (const [idx, shape] of SHAPE_MATCH_INDEXES) {
    if (match[idx]) {
      return { shape, label: cleanLabel(match[idx]) };
    }
  }
  return { shape: 'rect', label: cleanLabel(match[8] || '') };
}

function upsertNode(nodesMap, id, label, shape = 'rect') {
  const existing = nodesMap.get(id);
  if (!existing) {
    if (nodesMap.size < MAX_NODES) {
      nodesMap.set(id, { id, label: label || id, shape });
    }
    return;
  }
  if (label) {
    existing.label = label;
  }
  if (shape && shape !== 'rect') {
    existing.shape = shape;
  }
}

function parseChainSegment(seg, nodesMap, edges) {
  const labelled = LABELLED_ARROW_RE.exec(seg);
  const normalized = labelled
    ? `${labelled[1]} -->|${labelled[2].trim()}| ${labelled[3]}`
    : seg;
  const parts = normalized
    .split(ARROW_SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return;
  }
  let prevId = null;
  for (const part of parts) {
    const match = NODE_SPEC_RE.exec(part);
    if (!match) {
      return;
    }
    const id = match[2];
    const { shape, label } = detectShape(match);
    upsertNode(nodesMap, id, label, shape);
    if (prevId !== null && edges.length < MAX_EDGES) {
      edges.push({ from: prevId, to: id, label: (match[1] || '').trim() });
    }
    prevId = id;
  }
}

export function parseMermaidFlow(source) {
  const rawLines = String(source ?? '').split('\n');
  let direction = 'LR';
  const nodesMap = new Map();
  const edges = [];
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('%%')) {
      continue;
    }
    const dirMatch = /^(?:graph|flowchart)\s+(TD|TB|BT|LR|RL)\b/i.exec(trimmed);
    if (dirMatch) {
      const code = dirMatch[1].toUpperCase();
      direction = code === 'TB' ? 'TD' : code;
      continue;
    }
    for (const seg of trimmed.split(';')) {
      const piece = seg.trim();
      if (/(?:-->|==>|-\.->|---)/.test(piece)) {
        parseChainSegment(piece, nodesMap, edges);
      }
    }
  }
  return { direction, nodes: [...nodesMap.values()], edges };
}

function drawEdgeLabel(mx, my, label) {
  if (!label) {
    return '';
  }
  const w = Math.max(36, estimateWidth(label, 28) - 16);
  return (
    `<rect x="${mx - w / 2}" y="${my - 12}" width="${w}" height="17" ` +
    `rx="4" fill="var(--paper)" fill-opacity="0.92"/>` +
    `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" ` +
    `font-family="var(--mono)" fill="var(--ink-2)">` +
    `${escapeHtml(label)}</text>`
  );
}

function drawSvgEdge(a, b, label, { isVert, markerId }) {
  if (!a || !b) {
    return '';
  }
  const x1 = isVert ? a.x + a.nw / 2 : a.x + a.nw;
  const y1 = isVert ? a.y + a.nh : a.y + a.nh / 2;
  const x2 = isVert ? b.x + b.nw / 2 : b.x;
  const y2 = isVert ? b.y : b.y + b.nh / 2;
  const backEdge = isVert ? y2 <= y1 : x2 <= x1;
  const cx = (x1 + x2) / 2;
  const cy = backEdge ? Math.min(y1, y2) - 42 : (y1 + y2) / 2;
  const d = backEdge
    ? `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`
    : `M ${x1} ${y1} C ${cx} ${y1} ${cx} ${y2} ${x2} ${y2}`;
  return (
    `<path d="${d}" fill="none" stroke="var(--ink-2)" stroke-width="1.35" ` +
    `marker-end="url(#${markerId})"/>${drawEdgeLabel(cx, cy - 4, label)}`
  );
}

function drawSvgNode(node, box, isLast) {
  const stroke = isLast ? 'var(--vermilion)' : 'var(--ink)';
  const fill = isLast ? 'var(--vermilion-wash)' : 'var(--card)';
  const rx = node.shape === 'round' || node.shape === 'stadium' ? 18 : 7;
  const shapeSvg =
    node.shape === 'diamond'
      ? `<polygon points="${box.x + box.nw / 2},${box.y} ` +
        `${box.x + box.nw},${box.y + box.nh / 2} ` +
        `${box.x + box.nw / 2},${box.y + box.nh} ` +
        `${box.x},${box.y + box.nh / 2}" fill="${fill}" ` +
        `stroke="${stroke}" stroke-width="1.35"/>`
      : `<rect x="${box.x}" y="${box.y}" width="${box.nw}" ` +
        `height="${box.nh}" rx="${rx}" fill="${fill}" ` +
        `stroke="${stroke}" stroke-width="1.35"/>`;
  return (
    `<g>${shapeSvg}<text x="${box.x + box.nw / 2}" ` +
    `y="${box.y + box.nh / 2 + 4}" text-anchor="middle" font-size="12.5" ` +
    `font-family="var(--sans)" fill="var(--ink)">` +
    `${escapeHtml(node.label)}</text></g>`
  );
}

export function renderMermaidSvg(source, blockId = '') {
  const trimmed = String(source ?? '').trim();
  const graph = parseMermaidFlow(trimmed);
  if (graph.nodes.length === 0) {
    return `<pre class="diagram-fallback">${escapeHtml(trimmed)}</pre>`;
  }
  const markerId = hashMarkerId(`${blockId}:${trimmed}`);
  const opts = {
    isVert: graph.direction === 'TD' || graph.direction === 'BT',
    markerId
  };
  const pos = layoutDag(graph.nodes, graph.edges, graph.direction, 46);
  const boxes = [...pos.values()];
  const maxX = Math.max(...boxes.map((p) => p.x + p.nw)) + 36;
  const maxY = Math.max(...boxes.map((p) => p.y + p.nh)) + 40;
  const edges = graph.edges
    .map((e) => drawSvgEdge(pos.get(e.from), pos.get(e.to), e.label, opts))
    .join('');
  const nodes = graph.nodes
    .map((n, i) => drawSvgNode(n, pos.get(n.id), i === graph.nodes.length - 1))
    .join('');
  return (
    `<svg class="pocket-diagram-svg" viewBox="0 0 ${maxX} ${maxY}" ` +
    `role="img" aria-label="Mermaid Diagram"><defs><marker id="${markerId}" ` +
    `viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" ` +
    `orient="auto-start-reverse"><path d="M 1 2 L 8 5 L 1 8 z" ` +
    `fill="var(--ink-2)"/></marker></defs>${edges}${nodes}</svg>`
  );
}

const BOARD_TONES = Object.freeze({
  default: { bg: 'var(--card)', stroke: 'var(--ink)' },
  accent: { bg: 'var(--vermilion-wash)', stroke: 'var(--vermilion)' },
  ok: { bg: 'var(--pine-wash)', stroke: 'var(--pine)' },
  muted: { bg: 'var(--subtle)', stroke: 'var(--ink-2)' }
});

function buildBoardArrow(edge, pos, isVert) {
  const s = pos.get(String(edge.from));
  const d = pos.get(String(edge.to));
  if (!s || !d) {
    return null;
  }
  const sx = isVert ? s.x + s.nw / 2 : s.x + s.nw;
  const sy = isVert ? s.y + s.nh : s.y + s.nh / 2;
  const dx = isVert ? d.x + d.nw / 2 : d.x;
  const dy = isVert ? d.y : d.y + d.nh / 2;
  return {
    id: `edge_${edge.from}_${edge.to}`,
    type: 'arrow',
    fromId: String(edge.from),
    toId: String(edge.to),
    x: sx,
    y: sy,
    points: [[0, 0], [dx - sx, dy - sy]],
    label: String(edge.label || ''),
    strokeColor: 'var(--ink-2)'
  };
}

export function compileBoardDsl(dsl) {
  const nodes = Array.isArray(dsl?.nodes) ? dsl.nodes.slice(0, MAX_NODES) : [];
  const edges = Array.isArray(dsl?.edges) ? dsl.edges.slice(0, MAX_EDGES) : [];
  const dir = String(dsl?.direction || 'LR').toUpperCase();
  const isVert = dir === 'TD' || dir === 'BT';
  const pos = layoutDag(nodes, edges, dir, 58);
  const elements = nodes.map((n) => {
    const id = String(n.id);
    const box = pos.get(id) || { x: 36, y: 40, nw: 176, nh: 58 };
    const tone = BOARD_TONES[n.tone] || BOARD_TONES.default;
    return {
      id,
      type: n.shape || 'rectangle',
      x: box.x,
      y: box.y,
      width: box.nw,
      height: box.nh,
      label: String(n.label || id),
      backgroundColor: tone.bg,
      strokeColor: tone.stroke
    };
  });
  for (const edge of edges) {
    const arrow = buildBoardArrow(edge, pos, isVert);
    if (arrow) {
      elements.push(arrow);
    }
  }
  return {
    type: 'pocket-whiteboard',
    version: 1,
    title: dsl?.title || '自由白板',
    elements
  };
}
