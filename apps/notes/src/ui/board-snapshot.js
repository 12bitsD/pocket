import { escapeHtml } from '../domain/blocks.js';

const COLOR_RE = /^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\))$/i;

function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function color(val, fallback) {
  const s = String(val ?? '').trim();
  return COLOR_RE.test(s) ? s : fallback;
}

function shapeMarkup(el) {
  const x = num(el.x, 24);
  const y = num(el.y, 24);
  const w = Math.max(40, num(el.width, 160));
  const h = Math.max(32, num(el.height, 56));
  const cx = x + w / 2;
  const cy = y + h / 2;
  const fill = color(el.backgroundColor, 'var(--card)');
  const stroke = color(el.strokeColor, 'var(--ink)');
  const common = `fill="${fill}" stroke="${stroke}" stroke-width="1.5"`;
  if (el.type === 'ellipse') {
    return `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" ${common}/>`;
  }
  if (el.type === 'diamond') {
    const pts = `${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`;
    return `<polygon points="${pts}" ${common}/>`;
  }
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ${common}/>`;
}

function renderNode(el) {
  const x = num(el.x, 24) + Math.max(40, num(el.width, 160)) / 2;
  const y = num(el.y, 24) + Math.max(32, num(el.height, 56)) / 2 + 4;
  return (
    `<g>${shapeMarkup(el)}<text x="${x}" y="${y}" text-anchor="middle" ` +
    `font-size="12.5" font-family="var(--sans)" fill="var(--ink)">` +
    `${escapeHtml(el.label || '')}</text></g>`
  );
}

function renderEdge(el, markerId) {
  const x1 = num(el.x, 0);
  const y1 = num(el.y, 0);
  const pts =
    Array.isArray(el.points) && el.points.length >= 2
      ? el.points
      : [[0, 0], [80, 0]];
  const poly = pts
    .map((p) => `${x1 + num(p?.[0])},${y1 + num(p?.[1])}`)
    .join(' ');
  const end = pts[pts.length - 1] || [80, 0];
  const mx = x1 + num(end[0]) / 2;
  const my = y1 + num(end[1]) / 2 - 6;
  const stroke = color(el.strokeColor, 'var(--ink-2)');
  const lbl = el.label
    ? `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" ` +
      `font-family="var(--mono)" fill="var(--ink-2)">` +
      `${escapeHtml(el.label)}</text>`
    : '';
  return (
    `<polyline points="${poly}" fill="none" stroke="${stroke}" ` +
    `stroke-width="1.5" marker-end="url(#${markerId})"/>${lbl}`
  );
}

export function parseSnapshotElements(rawContent) {
  try {
    const parsed = JSON.parse(rawContent || '{}');
    return Array.isArray(parsed?.elements) ? parsed.elements : [];
  } catch {
    return [];
  }
}

export function renderBoardSnapshotSvg(rawContent, blockId) {
  const elements = parseSnapshotElements(rawContent);
  const shapes = elements.filter((e) => e.type !== 'arrow');
  const edges = elements.filter((e) => e.type === 'arrow');
  const maxX = Math.max(
    760,
    ...shapes.map((s) => num(s.x) + num(s.width, 160) + 60)
  );
  const maxY = Math.max(
    260,
    ...shapes.map((s) => num(s.y) + num(s.height, 56) + 60)
  );
  const safeId = String(blockId || 'x').replace(/[^a-zA-Z0-9_-]/g, '_');
  const markerId = `snap-arr-${safeId}`;
  return (
    `<svg class="cv-snapshot-svg" viewBox="0 0 ${maxX} ${maxY}" ` +
    `role="img" aria-label="画板快照"><defs><marker id="${markerId}" ` +
    `viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" ` +
    `orient="auto-start-reverse"><path d="M 1 2 L 8 5 L 1 8 z" ` +
    `fill="var(--ink-2)"/></marker></defs>` +
    `${edges.map((e) => renderEdge(e, markerId)).join('')}` +
    `${shapes.map(renderNode).join('')}</svg>`
  );
}
