import { escapeHtml, renderLatexHtml } from './blocks.js';

export { renderLatexHtml };

const NODE_TOKEN_RE = /^(?:\|([^|]+)\|\s*)?([A-Za-z0-9_]+)(?:\[([^\]]+)\])?$/;

function hashMarkerId(text) {
  let acc = 5381;
  for (let i = 0; i < text.length; i += 1) {
    acc = ((acc << 5) + acc + text.charCodeAt(i)) >>> 0;
  }
  return `pk-arr-${acc.toString(36)}`;
}

function upsertNode(nodesMap, id, label) {
  const existing = nodesMap.get(id);
  if (!existing) {
    nodesMap.set(id, { id, label: label || id });
  } else if (label) {
    existing.label = label;
  }
}

function parseChainedEdgeLine(line, nodesMap, edges) {
  const parts = line
    .split(/\s*-->\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return;
  }
  let prevId = null;
  for (const part of parts) {
    const match = NODE_TOKEN_RE.exec(part);
    if (!match) {
      return;
    }
    const [, edgeLbl, id, lbl] = match;
    upsertNode(nodesMap, id, lbl);
    if (prevId !== null) {
      edges.push({ from: prevId, to: id, label: (edgeLbl || '').trim() });
    }
    prevId = id;
  }
}

export function parseMermaidFlow(source) {
  const lines = String(source ?? '').split('\n');
  const direction = /^\s*(graph|flowchart)\s+(TD|TB)/i.test(lines[0] || '')
    ? 'TD'
    : 'LR';
  const nodesMap = new Map();
  const edges = [];
  for (const line of lines) {
    if (line.includes('-->')) {
      parseChainedEdgeLine(line, nodesMap, edges);
    }
  }
  return { direction, nodes: [...nodesMap.values()], edges };
}

function drawSvgEdge(a, b, label, box) {
  if (!a || !b) {
    return '';
  }
  const x1 = box.isTd ? a.x + box.nw / 2 : a.x + box.nw;
  const y1 = box.isTd ? a.y + box.nh : a.y + box.nh / 2;
  const x2 = box.isTd ? b.x + box.nw / 2 : b.x;
  const y2 = box.isTd ? b.y : b.y + box.nh / 2;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - 6;
  const lbl = label
    ? `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" ` +
      `font-family="var(--mono)" fill="var(--ink-3)">` +
      `${escapeHtml(label)}</text>`
    : '';
  return (
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ` +
    `stroke="var(--ink-2)" stroke-width="1.3" ` +
    `marker-end="url(#${box.markerId})"/>${lbl}`
  );
}

function drawSvgNode(node, pos, { isLast, nw, nh }) {
  const stroke = isLast ? 'var(--vermilion)' : 'var(--ink)';
  const fill = isLast ? 'var(--vermilion-wash)' : 'var(--card)';
  return (
    `<g><rect x="${pos.x}" y="${pos.y}" width="${nw}" height="${nh}" rx="7" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="1.35"/>` +
    `<text x="${pos.x + nw / 2}" y="${pos.y + nh / 2 + 4}" ` +
    `text-anchor="middle" font-size="12.5" font-family="var(--sans)" ` +
    `fill="var(--ink)">${escapeHtml(node.label)}</text></g>`
  );
}

function layoutGraphNodes(nodes, isTd) {
  const pos = new Map();
  nodes.forEach((node, idx) => {
    const x = isTd ? 40 + (idx % 2) * 220 : 28 + idx * 220;
    const y = isTd ? 28 + idx * 92 : 36;
    pos.set(node.id, { x, y });
  });
  return pos;
}

export function renderMermaidSvg(source) {
  const trimmed = String(source ?? '').trim();
  const graph = parseMermaidFlow(trimmed);
  if (graph.nodes.length === 0) {
    return `<pre class="diagram-fallback">${escapeHtml(trimmed)}</pre>`;
  }
  const markerId = hashMarkerId(trimmed);
  const box = { isTd: graph.direction === 'TD', nw: 164, nh: 46, markerId };
  const pos = layoutGraphNodes(graph.nodes, box.isTd);
  const pts = [...pos.values()];
  const maxX = Math.max(...pts.map((p) => p.x)) + box.nw + 32;
  const maxY = Math.max(...pts.map((p) => p.y)) + box.nh + 36;
  const edges = graph.edges
    .map((e) => drawSvgEdge(pos.get(e.from), pos.get(e.to), e.label, box))
    .join('');
  const nodes = graph.nodes
    .map((n, i) =>
      drawSvgNode(n, pos.get(n.id), {
        ...box,
        isLast: i === graph.nodes.length - 1
      })
    )
    .join('');
  return (
    `<svg class="pocket-diagram-svg" viewBox="0 0 ${maxX} ${maxY}" ` +
    `role="img" aria-label="Diagram"><defs><marker id="${markerId}" ` +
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

function buildBoardArrow(edge, coords, { isTd, nw, nh }) {
  const s = coords.get(String(edge.from));
  const d = coords.get(String(edge.to));
  if (!s || !d) {
    return null;
  }
  const sx = isTd ? s.x + nw / 2 : s.x + nw;
  const sy = isTd ? s.y + nh : s.y + nh / 2;
  const dx = isTd ? d.x + nw / 2 : d.x;
  const dy = isTd ? d.y : d.y + nh / 2;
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

function buildBoardLayout(nodes, isTd) {
  const coords = new Map();
  const elements = nodes.map((n, idx) => {
    const x = 36 + (isTd ? idx % 2 : idx) * 236;
    const y = 40 + (isTd ? Math.floor(idx / 2) : 0) * 116;
    const tone = BOARD_TONES[n.tone] || BOARD_TONES.default;
    coords.set(String(n.id), { x, y });
    return {
      id: String(n.id),
      type: n.shape || 'rectangle',
      x,
      y,
      width: 176,
      height: 58,
      label: String(n.label || n.id),
      backgroundColor: tone.bg,
      strokeColor: tone.stroke
    };
  });
  return { coords, elements };
}

export function compileBoardDsl(dsl) {
  const nodes = Array.isArray(dsl?.nodes) ? dsl.nodes : [];
  const edges = Array.isArray(dsl?.edges) ? dsl.edges : [];
  const isTd = String(dsl?.direction || 'LR').toUpperCase() === 'TD';
  const { coords, elements } = buildBoardLayout(nodes, isTd);
  const box = { isTd, nw: 176, nh: 58 };
  for (const edge of edges) {
    const built = buildBoardArrow(edge, coords, box);
    if (built) {
      elements.push(built);
    }
  }
  return {
    type: 'pocket-whiteboard',
    version: 1,
    title: dsl?.title || '自由白板',
    elements
  };
}
