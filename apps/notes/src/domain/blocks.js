import { renderInlineHtml } from './inline-html.js';
import { inlinePlainText } from './inline-tokens.js';
import { escapeHtml, renderLatexHtml } from './latex.js';
import { exportNoteMarkdown } from './markdown-export.js';

export { escapeHtml, exportNoteMarkdown, inlinePlainText, renderLatexHtml };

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

const KIND_WIDTHS = Object.freeze({
  code: 'outset',
  table: 'outset',
  diagram: 'outset',
  media: 'outset',
  html_canvas: 'wide',
  whiteboard: 'wide'
});

export function blockWidth(blk) {
  const kind = blk?.kind || 'paragraph';
  const fallback = blk?.props?.kind === 'audio'
    ? 'body'
    : KIND_WIDTHS[kind] || 'body';
  return safeWidth(blk?.width, fallback);
}

export function buildCalendarDeepLink(entityKind, entityId) {
  const kind = encodeURIComponent(String(entityKind || 'event'));
  return `pocket-calendar://${kind}/${encodeURIComponent(entityId || '')}`;
}

export function renderInlineMarkdown(raw) {
  return renderInlineHtml(raw);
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
  if (/^\$\$[^$]+\$\$$/.test(trimmed)) {
    const inner = trimmed.slice(2, -2).trim();
    if (inner) {
      return mkQuickBlock('math', inner);
    }
  }
  const fenceMatch = /^```([a-zA-Z0-9_-]*)[ \t]*\n([\s\S]*?)```$/.exec(trimmed);
  if (fenceMatch) {
    return mkQuickBlock('code', fenceMatch[2].replace(/\s+$/, ''), {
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

const corpusCache = new WeakMap();

function buildNoteCorpus(note) {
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
      blk.content,
      blk.summary,
      blk.caption,
      blk.props?.title,
      blk.props?.transcript,
      blk.props?.lang
    );
  }
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function noteSearchCorpus(note) {
  const stamp = [
    note.updated_at,
    note.title,
    note.blocks?.length || 0
  ].join('|');
  const cached = corpusCache.get(note);
  if (cached && cached.stamp === stamp) {
    return cached.text;
  }
  const text = buildNoteCorpus(note);
  corpusCache.set(note, { stamp, text });
  return text;
}

function compileSearchQuery(raw) {
  const norm = String(raw ?? '').normalize('NFKC').trim().toLowerCase();
  const latin = norm.match(/[a-z0-9_.-]+/g) || [];
  const cjkParts = norm.match(/[\u3400-\u9fff\uf900-\ufaff]+/g) || [];
  const bigrams = [];
  for (const part of cjkParts) {
    if (part.length <= 2) {
      bigrams.push(part);
    } else {
      for (let i = 0; i < part.length - 1; i += 1) {
        bigrams.push(part.slice(i, i + 2));
      }
    }
  }
  return { raw: norm, latin, cjkPhrase: cjkParts.join(''), cjkParts, bigrams };
}

function cjkMatchStats(hay, q) {
  const phraseHit = Boolean(q.cjkPhrase && hay.includes(q.cjkPhrase));
  const partsHit = q.cjkParts.every((p) => hay.includes(p));
  const gramHits = q.bigrams.filter((g) => hay.includes(g)).length;
  const gramOk =
    q.bigrams.length > 0 && gramHits / q.bigrams.length >= 0.6;
  return { phraseHit, partsHit, gramHits, gramOk };
}

function titleTagBonus(note, q) {
  const title = String(note.title || '').normalize('NFKC').toLowerCase();
  const tags = (note.tags || []).join(' ').toLowerCase();
  let bonus = 0;
  if (title.includes(q.raw)) {
    bonus += 100;
  }
  if (q.cjkPhrase && title.includes(q.cjkPhrase)) {
    bonus += 40;
  }
  bonus += q.latin.filter((t) => title.includes(t)).length * 30;
  bonus += q.latin.filter((t) => tags.includes(t)).length * 20;
  return bonus;
}

function scoreNoteSearch(note, hay, q) {
  if (!q.raw) {
    return 1;
  }
  if (!q.latin.every((tok) => hay.includes(tok))) {
    return 0;
  }
  const hasCjk = Boolean(q.cjkPhrase || q.cjkParts.length > 0);
  const cjk = cjkMatchStats(hay, q);
  const cjkHit = cjk.phraseHit || cjk.partsHit || cjk.gramOk;
  if (hasCjk && !cjkHit) {
    return 0;
  }
  const base = 1 + cjk.gramHits * 2 + (note.pinned ? 5 : 0);
  return base + (cjk.phraseHit ? 15 : 0) + titleTagBonus(note, q);
}

export function searchNotes(notes, query) {
  const q = compileSearchQuery(query);
  if (!q.raw) {
    return notes;
  }
  return notes
    .map((note) => ({
      note,
      score: scoreNoteSearch(note, noteSearchCorpus(note), q)
    }))
    .filter((entry) => entry.score > 0)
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
