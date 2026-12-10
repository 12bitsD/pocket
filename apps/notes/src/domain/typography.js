import { inlinePlainText } from './inline-tokens.js';

const PROSE_KINDS = new Set([
  'paragraph', 'heading', 'quote', 'callout', 'list', 'entry_stamp'
]);
const PRESET_SCALE = Object.freeze({
  paper: 1.0,
  editorial: 1.08,
  compact: 1.16
});
const MEASURE_SCALE = Object.freeze({
  narrow: 0.9,
  paper: 1.0,
  balanced: 1.08,
  wide: 1.18
});
const URL_RE = /https?:\/\/\S+/g;

function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

function isFullWidth(cp) {
  return (
    (cp >= 0x2e80 && cp <= 0x9fff) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0x20000 && cp <= 0x2fa1f)
  );
}

function countScripts(text) {
  let cjk = 0;
  let latin = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (isFullWidth(cp)) {
      cjk += 1;
    } else if (
      (cp >= 0x41 && cp <= 0x5a) ||
      (cp >= 0x61 && cp <= 0x7a) ||
      (cp >= 0x30 && cp <= 0x39)
    ) {
      latin += 1;
    }
  }
  return { cjk, latin };
}

function smoothedScriptRatio(blocks) {
  const prose = (blocks || [])
    .filter((b) => PROSE_KINDS.has(b.kind))
    .map((b) => inlinePlainText(b.text || '').replace(URL_RE, ''))
    .join(' ');
  const { cjk, latin } = countScripts(prose);
  return (cjk + 80) / (cjk + latin + 160);
}

export function computeMeasureEm(blocks, opts = {}) {
  const p = smoothedScriptRatio(blocks);
  const targetChars = 36 * p + 72 * (1 - p);
  const avgWidth = 1.0 * p + 0.5 * (1 - p);
  const presetScale = PRESET_SCALE[opts.preset] || 1;
  const measureScale = MEASURE_SCALE[opts.measure] || 1;
  const em = targetChars * avgWidth * presetScale * measureScale;
  return Math.round(clamp(em, 28, 44) * 100) / 100;
}

const FIG_KINDS = new Set(['diagram', 'whiteboard', 'html_canvas']);
const LABELS = Object.freeze({
  zh: { fig: '图', tbl: '表' },
  en: { fig: 'Fig.', tbl: 'Table' }
});

function shouldNumber(blk) {
  const hasCap = Boolean(String(blk.caption || '').trim());
  return hasCap || blk.props?.numbered === true;
}

function isNumberedFigure(blk) {
  if (blk.kind === 'media') {
    return blk.props?.kind === 'image' && shouldNumber(blk);
  }
  return FIG_KINDS.has(blk.kind) && shouldNumber(blk);
}

export function figureCategory(blk) {
  if (isNumberedFigure(blk)) {
    return 'fig';
  }
  if (blk.kind === 'table' && shouldNumber(blk)) {
    return 'tbl';
  }
  const hasMath = blk.kind === 'math' && Boolean(String(blk.text || '').trim());
  if (hasMath && blk.props?.numbered !== false) {
    return 'eq';
  }
  return null;
}

function formatLabel(cat, num, sec, locale) {
  const idx = sec > 0 ? `${sec}.${num}` : String(num);
  if (cat === 'eq') {
    return `(${idx})`;
  }
  const dict = LABELS[locale] || LABELS.en;
  return `${dict[cat]} ${idx}`;
}

function isTopHeading(blk) {
  return blk.kind === 'heading' && Number(blk.props?.level) === 1;
}

export function computeNumberingPlan(blocks, opts = {}) {
  const scheme = opts.scheme || 'global';
  const locale = opts.locale || 'en';
  const plan = new Map();
  const counters = { fig: 0, tbl: 0, eq: 0 };
  let sec = 0;
  for (const blk of blocks || []) {
    if (scheme === 'per-h1' && isTopHeading(blk)) {
      sec += 1;
      counters.fig = 0;
      counters.tbl = 0;
      counters.eq = 0;
    }
    const cat = figureCategory(blk);
    if (!cat) {
      continue;
    }
    counters[cat] += 1;
    const entry = plan.get(blk.id) || {};
    entry[cat] = formatLabel(cat, counters[cat], sec, locale);
    plan.set(blk.id, entry);
  }
  return plan;
}

const DECIMAL_RE =
  /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const NON_NUMERIC_RE =
  /`|\d+\.\d+\.|^[vV]\d|\d\s*[-–—]\s*\d|\d{4}-\d{1,2}/;
const NUM_UNIT_RE = /\s*(?:%|ms|s|kg|px|em|万|亿|元|倍)$/;

function isNumericCell(raw) {
  let s = String(raw || '').trim();
  if (!s || NON_NUMERIC_RE.test(s)) {
    return false;
  }
  s = s.replace(/^\((.*)\)$/, '-$1').replaceAll('−', '-');
  s = s.replace(/^[¥$€]\s*/, '').replace(NUM_UNIT_RE, '');
  if (/^[+-]?0\d/.test(s)) {
    return false;
  }
  return DECIMAL_RE.test(s);
}

function inferColumnAlign(rows, col) {
  const vals = rows.map((r) => r[col]).filter((c) => String(c || '').trim());
  if (vals.length < 3) {
    return 'left';
  }
  const hits = vals.filter(isNumericCell).length;
  return hits / vals.length >= 0.75 ? 'right' : 'left';
}

export function detectNumericColumns(rows, explicitAligns = []) {
  if (!rows || rows.length === 0) {
    return [];
  }
  const cols = Math.max(...rows.map((r) => r.length));
  const body = rows.slice(1);
  return Array.from({ length: cols }, (_, col) => {
    const explicit = explicitAligns[col];
    if (explicit === 'left' || explicit === 'center' || explicit === 'right') {
      return explicit;
    }
    return inferColumnAlign(body, col);
  });
}
