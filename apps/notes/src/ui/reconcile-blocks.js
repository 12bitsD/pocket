import { autoResizeTextarea } from './block-caret.js';

function buildRowElement(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

function syncActiveTextarea(row, blk) {
  const ta = row.querySelector('.typora-input');
  if (!ta) {
    return;
  }
  const raw = blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
  if (ta.value !== raw) {
    const pos = Math.min(ta.selectionStart ?? raw.length, raw.length);
    ta.value = raw;
    ta.setSelectionRange(pos, pos);
  }
  ta.className = `typora-input is-${blk.kind}`;
  autoResizeTextarea(ta);
}

function blockSig(blk, editingId) {
  const edit = blk.id === editingId;
  const props = JSON.stringify(blk.props || null);
  return `${blk.id}:${blk.kind}:${edit}:${props}:${blk.text || ''}:${blk.content || ''}`;
}

export function syncBlockRowSig(row, blk, editingId = null) {
  if (row && blk) {
    row._sig = blockSig(blk, editingId);
  }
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

export function reconcileBlockRows(container, blocks, renderRow, editingId) {
  const existing = indexBlockRows(container);
  const seen = new Set();
  let cursor = container.firstElementChild;
  for (const blk of blocks) {
    seen.add(blk.id);
    const prev = existing.get(blk.id) || null;
    if (prev && prev === cursor) {
      cursor = cursor.nextElementSibling;
    }
    let row = prev || buildRowElement(renderRow(blk));
    row = syncOneRow(row, blk, renderRow, editingId);
    if (row !== cursor) {
      container.insertBefore(row, cursor || null);
    }
  }
  for (const [bid, el] of existing.entries()) {
    if (!seen.has(bid)) {
      el.remove();
    }
  }
}
