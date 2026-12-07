export const THEME_LIST = Object.freeze([
  { id: 'linen', label: '暖亚麻纸', dark: false },
  { id: 'ivory', label: '象牙论文', dark: false },
  { id: 'sage', label: '青岚护眼', dark: false },
  { id: 'charcoal', label: '夜间炭纸', dark: true },
  { id: 'sepia-dark', label: '暖棕暗夜', dark: true }
]);

export const PRESET_LIST = Object.freeze([
  { id: 'paper', label: '论文 Paper' },
  { id: 'editorial', label: '刊物 Editorial' },
  { id: 'compact', label: '紧凑 Compact' }
]);

export const PDF_TEMPLATES = Object.freeze([
  { id: 'paper', label: 'Paper 论文', desc: '编号章节 · 矢量公式 · 图注' },
  { id: 'editorial', label: 'Editorial 刊物', desc: '保留纸墨色温与宽留白' },
  { id: 'clean', label: 'Clean 纯白', desc: '高对比省墨 · 紧凑打印' },
  { id: 'artboard', label: 'Artboard 画册', desc: '横向宽幅 · 完整展示画板' }
]);

export function escapeHtml(raw) {
  return String(raw ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function uid(prefix) {
  const rand = Math.random().toString(16).slice(2, 10);
  return `${prefix}_${rand}`;
}

const VALID_WIDTHS = new Set(['body', 'outset', 'wide']);

const GREEK = Object.freeze({
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  Delta: 'Δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  omega: 'ω',
  Omega: 'Ω',
  sum: '∑',
  prod: '∏',
  int: '∫',
  infty: '∞',
  approx: '≈',
  neq: '≠',
  le: '≤',
  ge: '≥',
  in: '∈',
  to: '→',
  mapsto: '↦',
  times: '×',
  cdot: '·',
  pm: '±'
});

export function safeWidth(raw, fallback = 'body') {
  return VALID_WIDTHS.has(raw) ? raw : fallback;
}

function formatLatexTokens(escapedExpr) {
  let out = escapedExpr.replace(/\\([a-zA-Z]+)(?![a-zA-Z])/g, (full, cmd) =>
    Object.prototype.hasOwnProperty.call(GREEK, cmd) ? GREEK[cmd] : full
  );
  out = out.replace(
    /\\frac\{([^{}]+)\}\{([^{}]+)\}/g,
    '<span class="math-frac"><span>$1</span>' +
      '<span class="math-den">$2</span></span>'
  );
  out = out.replace(
    /\\sqrt\{([^{}]+)\}/g,
    '<span class="math-sqrt">√<span class="math-rad">$1</span></span>'
  );
  out = out.replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>');
  out = out.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>');
  out = out.replace(/\^([a-zA-Z0-9])/g, '<sup>$1</sup>');
  out = out.replace(/_([a-zA-Z0-9])/g, '<sub>$1</sub>');
  return out;
}

export function renderLatexHtml(rawExpr) {
  return formatLatexTokens(escapeHtml(String(rawExpr ?? '').trim()));
}

export function renderInlineMarkdown(raw) {
  const slots = [];
  const stash = (html) => {
    const token = `\u0000S${slots.length}\u0000`;
    slots.push(html);
    return token;
  };
  let out = escapeHtml(raw);
  out = out.replace(/`([^`]+)`/g, (_, code) =>
    stash(`<code class="inline-code">${code}</code>`)
  );
  out = out.replace(/\$([^$\n]+)\$/g, (_, expr) =>
    stash(`<span class="inline-math">${formatLatexTokens(expr.trim())}</span>`)
  );
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    (_, label, url) =>
      stash(
        `<a class="inline-link" href="${url}" ` +
          `target="_blank" rel="noreferrer">${label}</a>`
      )
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/==([^=]+)==/g, '<mark class="ink-mark">$1</mark>');
  out = out.replace(
    /(^|\s)(@[a-z0-9][a-z0-9_-]{1,30})\b/gi,
    '$1<span class="mention-chip">$2</span>'
  );
  out = out.replace(
    /(^|\s)(#[\w\u4e00-\u9fa5/-]{1,24})/g,
    '$1<span class="tag-inline">$2</span>'
  );
  return out.replace(/\u0000S(\d+)\u0000/g, (_, idx) => slots[Number(idx)]);
}

function makeStampBlock(text) {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return {
    id: uid('blk'),
    kind: 'entry_stamp',
    width: 'body',
    text,
    props: { time: `${hh}:${mm}`, author: 'me' }
  };
}

function mkQuickBlock(kind, text, props = {}) {
  return { id: uid('blk'), kind, width: 'body', text, props };
}

export function parseQuickInput(text, noteKind = 'record') {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    return null;
  }
  const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
  if (headingMatch) {
    return mkQuickBlock('heading', headingMatch[2].trim(), {
      level: headingMatch[1].length
    });
  }
  if (trimmed.startsWith('> ')) {
    return mkQuickBlock('quote', trimmed.slice(2).trim());
  }
  if (
    trimmed.startsWith('$$') &&
    trimmed.endsWith('$$') &&
    trimmed.length > 4
  ) {
    return mkQuickBlock('math', trimmed.slice(2, -2).trim());
  }
  if (trimmed.startsWith('- ') || trimmed.startsWith('- [ ] ')) {
    return mkQuickBlock('list', trimmed);
  }
  if (noteKind === 'doc') {
    return mkQuickBlock('paragraph', trimmed);
  }
  return makeStampBlock(trimmed);
}

export function blockPreview(block) {
  const raw =
    block.summary ||
    block.caption ||
    block.text ||
    block.props?.title ||
    block.kind;
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, 72);
}

export function searchNotes(notes, query) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) {
    return notes;
  }
  return notes.filter((note) => {
    const hay = [
      note.title,
      note.summary,
      note.collection,
      ...(note.tags || []),
      ...(note.blocks || []).map(blockPreview)
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  });
}

function blockSig(blk) {
  return JSON.stringify([
    blk.kind,
    blk.width,
    blk.text || '',
    blk.caption || '',
    blk.summary || '',
    blk.content || '',
    blk.props || {}
  ]);
}

export function diffBlockLists(oldBlocks, newBlocks) {
  const oldMap = new Map(oldBlocks.map((b, i) => [b.id, { i, b }]));
  const newMap = new Map(newBlocks.map((b, i) => [b.id, { i, b }]));
  const diffs = [];
  for (const [idx, blk] of newBlocks.entries()) {
    const prev = oldMap.get(blk.id);
    if (!prev) {
      diffs.push({ op: 'added', blockId: blk.id, index: idx, after: blk });
    } else if (blockSig(prev.b) !== blockSig(blk)) {
      diffs.push({
        op: 'modified',
        blockId: blk.id,
        index: idx,
        before: prev.b,
        after: blk
      });
    }
  }
  for (const [idx, blk] of oldBlocks.entries()) {
    if (!newMap.has(blk.id)) {
      diffs.push({ op: 'removed', blockId: blk.id, index: idx, before: blk });
    }
  }
  return diffs;
}

export function exportNoteMarkdown(note) {
  const lines = [`# ${note.title}`, ''];
  if (note.summary) {
    lines.push(`> ${note.summary}`, '');
  }
  for (const blk of note.blocks || []) {
    lines.push(`<!-- blk:${blk.id} -->`);
    lines.push(formatBlockMd(blk));
    lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}

const MD_FORMATTERS = Object.freeze({
  heading: (b) => `${'#'.repeat(b.props?.level || 1)} ${b.text || ''}`,
  quote: (b) => `> ${b.text || ''}`,
  math: (b) => `$$\n${b.text || ''}\n$$`,
  code: (b) => `\`\`\`${b.props?.lang || ''}\n${b.text || ''}\n\`\`\``,
  html_canvas: (b) => `\`\`\`html:canvas\n${b.content || ''}\n\`\`\``,
  diagram: (b) => `\`\`\`mermaid\n${b.content || ''}\n\`\`\``,
  entry_stamp: (b) =>
    `**${b.props?.time || ''}** \`${b.props?.author || 'me'}\` ${b.text || ''}`
});

function formatBlockMd(blk) {
  const fn = MD_FORMATTERS[blk.kind];
  return fn ? fn(blk) : blk.text || '';
}
