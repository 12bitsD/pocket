import { blockPreview, inlinePlainText, searchNotes } from './blocks.js';

function countBy(items) {
  const map = new Map();
  for (const key of items) {
    if (key) {
      map.set(key, (map.get(key) || 0) + 1);
    }
  }
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function collectPaperFacets(notes) {
  const docs = (notes || []).filter((n) => n.kind === 'doc');
  return {
    total: docs.length,
    collections: countBy(docs.map((n) => n.collection || '未分组')),
    tags: countBy(docs.flatMap((n) => n.tags || []))
  };
}

function updatedStamp(note) {
  const raw = note.updated_at || note.commits?.at(-1)?.created_at || '';
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? ts : 0;
}

export function sortPapers(notes, sortBy = 'recent') {
  const list = [...(notes || [])];
  if (sortBy === 'title') {
    return list.sort((a, b) =>
      String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
    );
  }
  return list.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    return updatedStamp(b) - updatedStamp(a);
  });
}

export function filterPapers(notes, filter = {}) {
  let docs = (notes || []).filter((n) => n.kind === 'doc');
  if (filter.collection) {
    docs = docs.filter(
      (n) => (n.collection || '未分组') === filter.collection
    );
  }
  if (filter.tag) {
    docs = docs.filter((n) => (n.tags || []).includes(filter.tag));
  }
  const hasQuery = Boolean(String(filter.query || '').trim());
  docs = searchNotes(docs, filter.query || '');
  if (hasQuery) {
    const pinRank = (n) => Number(Boolean(n.pinned));
    return docs.sort((a, b) => pinRank(b) - pinRank(a));
  }
  return sortPapers(docs, filter.sort || 'recent');
}

export function parseTagList(raw) {
  const parts = String(raw || '')
    .split(/[,，\s]+/)
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean);
  return [...new Set(parts)].slice(0, 12);
}

const PREVIEW_KINDS = new Set(['paragraph', 'quote', 'callout', 'entry_stamp']);

function cleanBlockPreview(blk, noteTitle) {
  if (blk.kind === 'heading') {
    const txt = inlinePlainText(blk.text || '').trim();
    return txt === String(noteTitle || '').trim() ? '' : txt;
  }
  if (!PREVIEW_KINDS.has(blk.kind)) {
    return '';
  }
  const raw = blk.kind === 'entry_stamp'
    ? blk.text
    : blk.text || blockPreview(blk);
  return inlinePlainText(raw || '').replace(/\s+/g, ' ').trim();
}

function clipAtSentence(text, maxLen) {
  if (text.length <= maxLen) {
    return text;
  }
  const cut = text.slice(0, maxLen);
  const stops = ['。', '！', '. '].map((ch) => cut.lastIndexOf(ch));
  const stop = Math.max(...stops);
  if (stop >= Math.floor(maxLen * 0.5)) {
    return cut.slice(0, stop + 1);
  }
  return `${cut.trimEnd()}…`;
}

function collectExcerptParts(note, maxLen) {
  const parts = [];
  let total = 0;
  for (const blk of note.blocks || []) {
    const clean = cleanBlockPreview(blk, note.title);
    if (clean) {
      parts.push(clean);
      total += clean.length + 1;
    }
    if (total >= maxLen) {
      break;
    }
  }
  return parts;
}

export function paperExcerpt(note, maxLen = 120) {
  const summary = String(note.summary || '').trim();
  const stubExcerpt = String(note.excerpt || '').trim();
  if (summary || (note._stub && stubExcerpt)) {
    return clipAtSentence(summary || stubExcerpt, maxLen);
  }
  const parts = collectExcerptParts(note, maxLen);
  const empty = '空白 Paper，点击直接开始写作。';
  return parts.length ? clipAtSentence(parts.join(' '), maxLen) : empty;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatPaperDate(raw, todayIso = '') {
  if (!raw) {
    return '';
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return String(raw).slice(0, 10);
  }
  const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (todayIso && day === todayIso) {
    return `今天 ${time}`;
  }
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
