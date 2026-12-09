import { escapeHtml, renderLatexHtml } from './latex.js';

const CACHE_LIMIT = 500;
const FULLWIDTH_MAP = Object.freeze({
  '（': '(',
  '）': ')',
  '［': '[',
  '］': ']',
  '｛': '{',
  '｝': '}',
  '＋': '+',
  '－': '-',
  '＝': '=',
  '＜': '<',
  '＞': '>',
  '，': ',',
  '；': ';',
  '：': ':',
  '\u3000': ' ',
  '²': '^{2}',
  '³': '^{3}',
  '¹': '^{1}'
});
const FULLWIDTH_RE = /[（）［］｛｝＋－＝＜＞，；：\u3000²³¹]/g;
const BARE_CJK_RE =
  /([\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+)/g;
const VERBATIM_ARG_CMDS = new Set([
  'text', 'textrm', 'textsf', 'texttt', 'mathrm', 'mathbf', 'url', 'href'
]);
const CMD_NAME_RE = /^\\[a-zA-Z]+/;

function wrapBareCjk(segment) {
  return segment.replace(BARE_CJK_RE, (_m, run) => `\\text{${run}}`);
}

function normalizeOutsideText(segment) {
  const ascii = segment.replace(FULLWIDTH_RE, (ch) => FULLWIDTH_MAP[ch] || ch);
  return wrapBareCjk(ascii);
}

function skipBraceGroup(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '\\') {
      i += 1;
    } else if (src[i] === '{') {
      depth += 1;
    } else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  return src.length;
}

function skipCommand(src, slashIdx) {
  const m = CMD_NAME_RE.exec(src.slice(slashIdx, slashIdx + 32));
  if (!m) {
    return Math.min(src.length, slashIdx + 2);
  }
  let open = slashIdx + m[0].length;
  if (!VERBATIM_ARG_CMDS.has(m[0].slice(1))) {
    return open;
  }
  while (src[open] === ' ') {
    open += 1;
  }
  return src[open] === '{' ? skipBraceGroup(src, open) : open;
}

export function normalizeMathSource(raw) {
  const src = String(raw ?? '');
  let out = '';
  let plain = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      out += normalizeOutsideText(plain);
      plain = '';
      const next = skipCommand(src, i);
      out += src.slice(i, next);
      i = next;
      continue;
    }
    if (ch === '{' || ch === '}') {
      out += normalizeOutsideText(plain) + ch;
      plain = '';
    } else {
      plain += ch;
    }
    i += 1;
  }
  return out + normalizeOutsideText(plain);
}

const KATEX_BASE_OPTS = Object.freeze({
  throwOnError: false,
  trust: false,
  strict: 'ignore',
  maxExpand: 500,
  maxSize: 200,
  minRuleThickness: 0.05,
  output: 'html'
});

export class MathEngine {
  constructor() {
    this.katex = null;
    this.loading = null;
    this.cache = new Map();
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  warmup() {
    if (this.katex) {
      return Promise.resolve(this.katex);
    }
    if (!this.loading) {
      this.loading = import('katex')
        .then((mod) => {
          this.katex = mod.default || mod;
          for (const fn of this.listeners) {
            fn();
          }
          return this.katex;
        })
        .catch(() => {
          this.loading = null;
          return null;
        });
    }
    return this.loading;
  }

  readCache(key) {
    if (!this.cache.has(key)) {
      return null;
    }
    const val = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, val);
    return val;
  }

  writeCache(key, val) {
    if (this.cache.size >= CACHE_LIMIT) {
      this.cache.delete(this.cache.keys().next().value);
    }
    this.cache.set(key, val);
  }

  renderSafe(expr, displayMode, fallbackSrc) {
    try {
      return this.katex.renderToString(expr, {
        ...KATEX_BASE_OPTS,
        displayMode
      });
    } catch {
      return `<code class="math-fallback">${escapeHtml(fallbackSrc)}</code>`;
    }
  }

  render(raw, opts = {}) {
    if (!this.katex) {
      this.warmup();
      return renderLatexHtml(raw);
    }
    const displayMode = Boolean(opts.displayMode);
    const clipped = String(raw ?? '').slice(0, 8192);
    const expr = normalizeMathSource(clipped).slice(0, 16384);
    const key = `${displayMode ? 'D' : 'I'}:${expr}`;
    const hit = this.readCache(key);
    if (hit !== null) {
      return hit;
    }
    const html = this.renderSafe(expr, displayMode, clipped);
    this.writeCache(key, html);
    return html;
  }
}

export const mathEngine = new MathEngine();
