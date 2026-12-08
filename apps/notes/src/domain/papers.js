import { blockPreview, searchNotes } from './blocks.js';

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
  const raw = note.updated_at || note.commits?.[0]?.created_at || '';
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
  docs = searchNotes(docs, filter.query || '');
  return sortPapers(docs, filter.sort || 'recent');
}

export function parseTagList(raw) {
  const parts = String(raw || '')
    .split(/[,，\s]+/)
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean);
  return [...new Set(parts)].slice(0, 12);
}

const SKIP_PREVIEW_KINDS = new Set(['divider']);

function cleanBlockPreview(blk) {
  if (blk.kind === 'events' || SKIP_PREVIEW_KINDS.has(blk.kind)) {
    return '';
  }
  return String(blockPreview(blk) || '')
    .replace(/^[#>\-*+\s\d.[\]x]+/, '')
    .trim();
}

export function paperExcerpt(note, maxLen = 120) {
  const summary = String(note.summary || '').trim();
  const stubExcerpt = String(note.excerpt || '').trim();
  if (summary || (note._stub && stubExcerpt)) {
    return (summary || stubExcerpt).slice(0, maxLen);
  }
  for (const blk of note.blocks || []) {
    const clean = cleanBlockPreview(blk);
    if (clean) {
      return clean.slice(0, maxLen);
    }
  }
  return '空白 Paper，点击直接开始写作。';
}

export function formatPaperDate(raw, todayIso = '') {
  if (!raw) {
    return '';
  }
  const day = String(raw).slice(0, 10);
  const time = String(raw).slice(11, 16);
  if (todayIso && day === todayIso) {
    return time ? `今天 ${time}` : '今天';
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return day;
  }
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
