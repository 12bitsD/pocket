import { escapeHtml, renderLatexHtml } from './latex.js';
import { exportNoteMarkdown } from './markdown-export.js';

export { escapeHtml, exportNoteMarkdown, renderLatexHtml };

export const THEME_LIST = Object.freeze([
  { id: 'linen', label: '暖亚麻纸', dark: false, swatch: '#f6f3ec' },
  { id: 'ivory', label: '象牙论文', dark: false, swatch: '#fbfaf7' },
  { id: 'sage', label: '青岚护眼', dark: false, swatch: '#eef2ec' },
  { id: 'charcoal', label: '夜间炭纸', dark: true, swatch: '#191816' },
  { id: 'sepia-dark', label: '暖棕暗夜', dark: true, swatch: '#1d1a17' }
]);

export const PRESET_LIST = Object.freeze([
  { id: 'paper', label: '论文 Paper' },
  { id: 'editorial', label: '刊物 Editorial' },
  { id: 'compact', label: '紧凑 Compact' }
]);

export const PDF_TEMPLATES = Object.freeze([
  { id: 'paper', label: 'Paper 论文', desc: '编号章节 · 衬线字体 · 图注' },
  { id: 'editorial', label: 'Editorial 刊物', desc: '保留纸墨色温与宽留白' },
  { id: 'clean', label: 'Clean 纯白', desc: '高对比省墨 · 紧凑打印' },
  { id: 'artboard', label: 'Artboard 画册', desc: '横向宽幅 · 完整展示画板' }
]);

export function uid(prefix) {
  if (globalThis.crypto?.randomUUID) {
    const hex = globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 10);
    return `${prefix}_${hex}`;
  }
  const rand = Math.random().toString(16).slice(2, 10);
  const stamp = Date.now().toString(36).slice(-4);
  return `${prefix}_${stamp}${rand}`;
}

const VALID_WIDTHS = new Set(['body', 'outset', 'wide']);

export function safeWidth(raw, fallback = 'body') {
  return VALID_WIDTHS.has(raw) ? raw : fallback;
}

export function buildCalendarDeepLink(entityKind, entityId) {
  const kind = encodeURIComponent(String(entityKind || 'event'));
  return `pocket-calendar://${kind}/${encodeURIComponent(entityId || '')}`;
}

function isInlineMathValid(expr) {
  const inner = String(expr || '').trim();
  if (!inner || /^\d+(?:[.,]\d+)?$/.test(inner)) {
    return false;
  }
  return !/^\s|\s$/.test(expr);
}

function unescapeMath(expr) {
  return expr
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}

export function renderInlineMarkdown(raw) {
  const slots = [];
  const stash = (html) => {
    const token = `\u0000S${slots.length}\u0000`;
    slots.push(html);
    return token;
  };
  let out = escapeHtml(String(raw ?? '').replaceAll('\u0000', ''));
  out = out.replace(/``([^`]+(?:`[^`]+)*)``/g, (_, code) =>
    stash(`<code class="inline-code">${code.trim()}</code>`)
  );
  out = out.replace(/`([^`]+)`/g, (_, code) =>
    stash(`<code class="inline-code">${code}</code>`)
  );
  out = out.replace(/\$([^$\n]+)\$/g, (full, expr) => {
    if (!isInlineMathValid(expr)) {
      return full;
    }
    const html = renderLatexHtml(unescapeMath(expr));
    return stash(`<span class="inline-math">${html}</span>`);
  });
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    (_, label, url) =>
      stash(
        `<a class="inline-link" href="${url}" ` +
          `target="_blank" rel="noopener noreferrer">${label}</a>`
      )
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/==([^=]+)==/g, '<mark class="ink-mark">$1</mark>');
  out = out.replace(
    /(^|[^A-Za-z0-9_])(@[a-z0-9][a-z0-9_-]{1,30})(?![A-Za-z0-9_-])/gi,
    '$1<span class="mention-chip">$2</span>'
  );
  out = out.replace(
    /(^|[\s\u3000\u4e00-\u9fa5，。！？、])(#[\w\u4e00-\u9fa5/-]{1,24})/g,
    '$1<span class="tag-inline">$2</span>'
  );
  out = out.replaceAll('\n', '<br>');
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

function matchSpecialQuickBlock(trimmed) {
  const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
  if (headingMatch) {
    return mkQuickBlock('heading', headingMatch[2].trim(), {
      level: Math.min(3, headingMatch[1].length)
    });
  }
  const calloutMatch = /^>\s*\[!([a-zA-Z]+)\]\s*(.*)$/.exec(trimmed);
  if (calloutMatch) {
    return mkQuickBlock('callout', calloutMatch[2].trim(), {
      tone: calloutMatch[1].toLowerCase()
    });
  }
  if (trimmed.startsWith('> ')) {
    return mkQuickBlock('quote', trimmed.slice(2).trim());
  }
  if (/^---$|^\*\*\*$/.test(trimmed)) {
    return mkQuickBlock('divider', '');
  }
  return null;
}

export function parseQuickInput(text, noteKind = 'record') {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    return null;
  }
  const special = matchSpecialQuickBlock(trimmed);
  if (special) {
    return special;
  }
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
    const inner = trimmed.slice(2, -2).trim();
    if (inner) {
      return mkQuickBlock('math', inner);
    }
  }
  const fenceMatch = /^```([a-zA-Z0-9_-]*)\s*\n?([\s\S]*?)```$/.exec(trimmed);
  if (fenceMatch) {
    return mkQuickBlock('code', fenceMatch[2].trim(), {
      lang: fenceMatch[1] || ''
    });
  }
  if (/^(?:[-*+]|\d+\.)\s+/.test(trimmed)) {
    return mkQuickBlock('list', trimmed);
  }
  return noteKind === 'doc'
    ? mkQuickBlock('paragraph', trimmed)
    : makeStampBlock(trimmed);
}

export function blockPreview(block) {
  const raw =
    block.summary ||
    block.caption ||
    block.text ||
    block.props?.title ||
    block.props?.transcript ||
    block.kind;
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, 80);
}

function noteSearchCorpus(note) {
  const parts = [
    note.title,
    note.slug,
    note.summary,
    note.excerpt,
    note.collection,
    ...(note.tags || [])
  ];
  for (const blk of note.blocks || []) {
    parts.push(
      blk.text,
      blk.summary,
      blk.caption,
      blk.props?.title,
      blk.props?.transcript
    );
  }
  return parts.filter(Boolean).join(' ').toLowerCase();
}

export function searchNotes(notes, query) {
  const tokens = String(query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) {
    return notes;
  }
  return notes
    .map((note) => {
      const hay = noteSearchCorpus(note);
      const matched = tokens.every((tok) => hay.includes(tok));
      const titleHit = String(note.title || '')
        .toLowerCase()
        .includes(tokens[0]);
      return { note, matched, score: titleHit ? 2 : 1 };
    })
    .filter((entry) => entry.matched)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.note);
}

function canonicalProps(props) {
  if (!props || typeof props !== 'object') {
    return {};
  }
  return Object.fromEntries(
    Object.keys(props)
      .sort()
      .map((k) => [k, props[k]])
  );
}

function blockSig(blk) {
  return JSON.stringify([
    blk.kind,
    blk.width,
    blk.text || '',
    blk.caption || '',
    blk.summary || '',
    blk.content || '',
    canonicalProps(blk.props)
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
