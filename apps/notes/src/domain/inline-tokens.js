import { escapeHtml } from './latex.js';
import { mathEngine } from './math-engine.js';

const ESCAPABLE = /^[\\`*_{}[\]()#+\-.!$|~<>=@]$/;
const SPECIAL_RE = /[\\`$[*~=@#\n]/;
const MATH_OPEN_GUARD = /[\s$]/;
const CURRENCY_RE = /^\d+(?:[.,]\d+)?$/;
const CJK_OR_SPACE_RE = /[\s\u3000\u4e00-\u9fa5，。！？、]/;
const LINK_OPEN_RE = /^\[([^\]]+)\]\(/;
const MENTION_RE = /^@[a-z0-9][a-z0-9_-]{1,30}(?![A-Za-z0-9_-])/i;
const TAG_RE = /^#[\w\u4e00-\u9fa5/-]{1,24}/;
const MAX_INLINE_SCAN = 4096;

function findRun(src, start, ch) {
  let end = start;
  while (src[end] === ch) {
    end += 1;
  }
  return end - start;
}

export function isEscaped(src, idx) {
  let slashes = 0;
  for (let i = idx - 1; i >= 0 && src[i] === '\\'; i -= 1) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

function skipCodeSpan(src, start) {
  const ticks = findRun(src, start, '`');
  const close = src.indexOf('`'.repeat(ticks), start + ticks);
  return close < 0 ? -1 : close + ticks;
}

function skipProtectedSpan(src, idx) {
  if (src[idx] !== '`' || isEscaped(src, idx)) {
    return idx;
  }
  const end = skipCodeSpan(src, idx);
  return end > idx ? end - 1 : idx;
}

function findClosing(src, from, delim) {
  const limit = Math.min(src.length, from + MAX_INLINE_SCAN);
  for (let i = from; i < limit; i += 1) {
    i = skipProtectedSpan(src, i);
    if (!src.startsWith(delim, i) || isEscaped(src, i)) {
      continue;
    }
    if (delim === '*' && (src[i + 1] === '*' || src[i - 1] === '*')) {
      continue;
    }
    return i;
  }
  return -1;
}

function readCodeSpan(src, start) {
  const ticks = findRun(src, start, '`');
  const delim = '`'.repeat(ticks);
  const close = src.indexOf(delim, start + ticks);
  if (close < 0) {
    return null;
  }
  let inner = src.slice(start + ticks, close);
  if (inner.startsWith(' ') && inner.endsWith(' ') && inner.trim()) {
    inner = inner.slice(1, -1);
  }
  return {
    type: 'code',
    content: inner,
    end: close + ticks
  };
}

function isMathClose(src, close) {
  const prev = src[close - 1] || '';
  const next = src[close + 1] || '';
  return !/\s/.test(prev) && !/[0-9０-９]/.test(next);
}

function findMathClose(src, from) {
  const limit = Math.min(src.length, from + MAX_INLINE_SCAN);
  for (let i = from; i < limit; i += 1) {
    const ch = src[i];
    if (ch === '\n' && /^[ \t\u3000]*\n/.test(src.slice(i + 1, i + 160))) {
      return -1;
    }
    i = skipProtectedSpan(src, i);
    if (src[i] === '$' && !isEscaped(src, i) && isMathClose(src, i)) {
      return i;
    }
  }
  return -1;
}

function readMathSpan(src, start) {
  const next = src[start + 1] || '';
  if (!next || MATH_OPEN_GUARD.test(next)) {
    return null;
  }
  const close = findMathClose(src, start + 1);
  if (close < 0) {
    return null;
  }
  const inner = src.slice(start + 1, close);
  if (CURRENCY_RE.test(inner.trim())) {
    return null;
  }
  return { type: 'math', content: inner, end: close + 1 };
}

const WRAP_DELIMS = Object.freeze([
  { delim: '***', type: 'strong-em', wordGuard: false },
  { delim: '**', type: 'strong', wordGuard: false },
  { delim: '~~', type: 'del', wordGuard: false },
  { delim: '==', type: 'mark', wordGuard: false },
  { delim: '*', type: 'em', wordGuard: true }
]);

function canOpenWrap(src, start, delim, wordGuard) {
  const prev = start > 0 ? src[start - 1] : '';
  const next = src[start + delim.length] || '';
  if (!next || /\s/.test(next)) {
    return false;
  }
  const doubled = delim === '*' && src[start + 1] === '*';
  return !(wordGuard && (doubled || /[A-Za-z0-9*]/.test(prev)));
}

function readWrapped(src, start) {
  for (const { delim, type, wordGuard } of WRAP_DELIMS) {
    const from = start + delim.length;
    const matched = src.startsWith(delim, start);
    if (!matched || !canOpenWrap(src, start, delim, wordGuard)) {
      continue;
    }
    const close = findClosing(src, from, delim);
    if (close > from && !/\s/.test(src[close - 1])) {
      return {
        type,
        content: src.slice(from, close),
        end: close + delim.length
      };
    }
  }
  return null;
}

function readChip(src, start) {
  const ch = src[start];
  const prev = start > 0 ? src[start - 1] : '';
  if (ch === '@' && (!prev || !/[A-Za-z0-9_]/.test(prev))) {
    const m = MENTION_RE.exec(src.slice(start));
    if (m) {
      return { type: 'mention', content: m[0], end: start + m[0].length };
    }
  }
  if (ch === '#' && (!prev || CJK_OR_SPACE_RE.test(prev))) {
    const m = TAG_RE.exec(src.slice(start));
    if (m) {
      return { type: 'tag', content: m[0], end: start + m[0].length };
    }
  }
  return null;
}

function readEscape(src, start) {
  return ESCAPABLE.test(src[start + 1] || '')
    ? { type: 'text', content: src[start + 1], end: start + 2 }
    : null;
}

function readLinkUrl(src, from) {
  let depth = 1;
  for (let i = from; i < src.length; i += 1) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      return null;
    }
    if (ch === '(' && !isEscaped(src, i)) {
      depth += 1;
    } else if (ch === ')' && !isEscaped(src, i)) {
      depth -= 1;
      if (depth === 0) {
        return { url: src.slice(from, i), end: i + 1 };
      }
    }
  }
  return null;
}

function readLink(src, start) {
  const m = LINK_OPEN_RE.exec(src.slice(start, start + MAX_INLINE_SCAN));
  if (!m) {
    return null;
  }
  const tail = readLinkUrl(src, start + m[0].length);
  if (!tail || !/^https?:\/\//i.test(tail.url)) {
    return null;
  }
  return { type: 'link', label: m[1], url: tail.url, end: tail.end };
}

const SPECIAL_READERS = Object.freeze({
  '\n': (_src, start) => ({ type: 'br', content: '', end: start + 1 }),
  '\\': readEscape,
  '`': readCodeSpan,
  '$': readMathSpan,
  '*': readWrapped,
  '~': readWrapped,
  '=': readWrapped,
  '[': readLink,
  '@': readChip,
  '#': readChip
});

export function readSpecial(src, start) {
  return SPECIAL_READERS[src[start]]?.(src, start) || null;
}

export function tokenizeInline(raw) {
  const src = String(raw ?? '').replaceAll('\u0000', '');
  const tokens = [];
  let buf = '';
  let bufStart = 0;
  let idx = 0;
  while (idx < src.length) {
    const rest = src.slice(idx);
    const hit = SPECIAL_RE.exec(rest);
    if (!hit) {
      buf += rest;
      break;
    }
    const at = idx + hit.index;
    buf += src.slice(idx, at);
    const tok = readSpecial(src, at);
    if (tok) {
      if (buf) {
        tokens.push({ type: 'text', content: buf, start: bufStart, end: at });
        buf = '';
      }
      tokens.push({ ...tok, start: at });
      idx = tok.end;
      bufStart = idx;
    } else {
      buf += src[at];
      idx = at + 1;
    }
  }
  if (buf) {
    const end = src.length;
    tokens.push({ type: 'text', content: buf, start: bufStart, end });
  }
  return tokens;
}

const TOKEN_RENDERERS = Object.freeze({
  text: (t) => escapeHtml(t.content),
  br: () => '<br>',
  code: (t) => `<code class="inline-code">${escapeHtml(t.content)}</code>`,
  mention: (t) => `<span class="mention-chip">${escapeHtml(t.content)}</span>`,
  tag: (t) => `<span class="tag-inline">${escapeHtml(t.content)}</span>`
});

function renderToken(tok, renderMath) {
  const simple = TOKEN_RENDERERS[tok.type];
  if (simple) {
    return simple(tok);
  }
  if (tok.type === 'math') {
    const render = renderMath || ((expr) => mathEngine.render(expr));
    const html = render(tok.content);
    const src = escapeHtml(tok.content);
    return (
      `<span class="inline-math" data-tex="${src}" role="math" ` +
      `aria-label="${src}">${html}</span>`
    );
  }
  if (tok.type === 'link') {
    const label = renderTokens(tokenizeInline(tok.label), renderMath);
    const url = escapeHtml(tok.url);
    return (
      `<a class="inline-link" href="${url}" target="_blank" ` +
      `rel="noopener noreferrer">${label}</a>`
    );
  }
  const inner = renderTokens(tokenizeInline(tok.content), renderMath);
  if (tok.type === 'mark') {
    return `<mark class="ink-mark">${inner}</mark>`;
  }
  if (tok.type === 'strong-em') {
    return `<strong><em>${inner}</em></strong>`;
  }
  return `<${tok.type}>${inner}</${tok.type}>`;
}

function renderTokens(tokens, renderMath) {
  return tokens.map((t) => renderToken(t, renderMath)).join('');
}

export function renderInlineHtml(raw, renderMath = null) {
  return renderTokens(tokenizeInline(raw), renderMath);
}

const WRAP_TYPES = new Set(['strong', 'em', 'strong-em', 'del', 'mark']);

function tokenPlainText(t) {
  if (t.type === 'br') {
    return ' ';
  }
  if (t.type === 'link') {
    return inlinePlainText(t.label);
  }
  return WRAP_TYPES.has(t.type) ? inlinePlainText(t.content) : t.content;
}

export function inlinePlainText(raw) {
  return tokenizeInline(raw).map(tokenPlainText).join('');
}
