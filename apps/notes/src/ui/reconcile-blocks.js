import { blockWidth } from '../domain/blocks.js';
import { autoResizeTextarea } from './block-caret.js';

function buildRowElement(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

function syncActiveTextarea(row, blk) {
  const ta = row.querySelector('.typora-input');
  if (!ta || ta.dataset.composing === '1') {
    return;
  }
  const raw = blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
  if (ta.value !== raw) {
    const pos = Math.min(ta.selectionStart ?? raw.length, raw.length);
    ta.value = raw;
    ta.setSelectionRange(pos, pos);
  }
  const level = blk.props?.level || 1;
  const lvl = blk.kind === 'heading' ? ` is-h${level}` : '';
  ta.className = `typora-input is-${blk.kind}${lvl}`;
  row.dataset.kind = blk.kind;
  row.dataset.width = blockWidth(blk);
  if (blk.kind === 'heading') {
    row.dataset.level = String(level);
  }
  autoResizeTextarea(ta);
}

export function blockSig(blk, editingId) {
  const edit = blk.id === editingId;
  const props = JSON.stringify(blk.props || null);
  const meta = `${blk.width || ''}:${blk.caption || ''}:${blk.summary || ''}`;
  return `${blk.id}:${blk.kind}:${edit}:${props}:${meta}:${blk.text || ''}:${blk.content || ''}`;
}

function syncOneRow(row, blk, renderRow, editingId) {
  const sig = blockSig(blk, editingId);
  if (blk.id === editingId && row.contains(document.activeElement)) {
    syncActiveTextarea(row, blk);
    row._sig = sig;
    return row;
  }
  if (row._sig === sig) {
    const ta = row.querySelector('.typora-input');
    if (ta) {
      autoResizeTextarea(ta);
    }
    return row;
  }
  const fresh = buildRowElement(renderRow(blk));
  row.replaceWith(fresh);
  fresh._sig = sig;
  return fresh;
}

function indexBlockRows(container) {
  const map = new Map();
  for (const el of [...container.children]) {
    if (el.dataset?.blockWrap) {
      map.set(el.dataset.blockWrap, el);
    }
  }
  return map;
}

function placeBlockRow(container, blk, state, opts) {
  state.seen.add(blk.id);
  const prev = state.existing.get(blk.id) || null;
  const inPlace = Boolean(prev && prev === state.cursor);
  if (inPlace) {
    state.cursor = state.cursor.nextElementSibling;
  }
  const row = syncOneRow(
    prev || buildRowElement(opts.renderRow(blk)),
    blk,
    opts.renderRow,
    opts.editingId
  );
  if (!prev || row !== prev) {
    opts.decorateRow?.(row, blk);
  }
  if (!inPlace) {
    container.insertBefore(row, state.cursor || null);
  }
}

export function stampMountedRows(container, blocks, editingId = null) {
  const rows = indexBlockRows(container);
  for (const blk of blocks || []) {
    const row = rows.get(blk.id);
    if (row) {
      row._sig = blockSig(blk, editingId);
    }
  }
}

export function reconcileBlockRows(container, blocks, renderRow, opts = {}) {
  const state = {
    existing: indexBlockRows(container),
    seen: new Set(),
    cursor: container.firstElementChild
  };
  const cfg = opts || {};
  const ctx = {
    renderRow,
    editingId: cfg.editingId ?? null,
    decorateRow: cfg.decorateRow
  };
  for (const blk of blocks) {
    placeBlockRow(container, blk, state, ctx);
  }
  for (const [bid, el] of state.existing.entries()) {
    if (!state.seen.has(bid)) {
      el.remove();
    }
  }
}
