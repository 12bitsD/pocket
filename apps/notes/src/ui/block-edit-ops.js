import { uid } from '../domain/blocks.js';
import {
  focusBlockAt,
  insertParagraphAfter
} from './block-caret.js';
import { splitListBlock } from './list-editing.js';
import { playTactileCue } from './tactile.js';

const PARAGRAPH = 'paragraph';

export const PROSE_KINDS = new Set([
  PARAGRAPH, 'heading', 'quote', 'callout', 'entry_stamp'
]);
const TEXTUAL_KINDS = new Set([
  ...PROSE_KINDS, 'list', 'code', 'math', 'diagram'
]);

export function findBlock(note, bid) {
  const blocks = note?.blocks || [];
  const idx = blocks.findIndex((b) => b.id === bid);
  return { blocks, idx, blk: idx >= 0 ? blocks[idx] : null };
}

function blockRaw(blk) {
  return blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
}

export function saveBlockQuiet(store, noteId, bid, rawText) {
  const note = store.noteById(noteId);
  const { blk } = findBlock(note, bid);
  const staged = store.hasStagedBlock?.(bid);
  const dirty = staged || (blk && blockRaw(blk) !== rawText);
  if (blk && dirty) {
    const key = blk.kind === 'diagram' ? 'content' : 'text';
    store.saveBlockQuiet(noteId, bid, { [key]: rawText });
  }
}

function splitProseBlock(ctx) {
  const before = ctx.ta.value.slice(0, ctx.ta.selectionStart);
  const after = ctx.ta.value.slice(ctx.ta.selectionEnd);
  const kind = ctx.blk.kind;
  const nextKind = kind === 'heading' ? PARAGRAPH : kind;
  const nextProps = kind === 'entry_stamp' ? ctx.blk.props : {};
  ctx.store.updateBlockByNote(ctx.noteId, ctx.blk.id, { text: before }, '编辑');
  const created = ctx.store.insertBlockAfter(
    ctx.noteId,
    ctx.blk.id,
    { id: uid('blk'), kind: nextKind, text: after, props: nextProps },
    '分段'
  );
  if (created) {
    focusBlockAt(ctx.store, created.id, 0);
  }
}

export function handleEnterInBlock(ctx) {
  if (ctx.blk.kind === 'list') {
    splitListBlock(ctx);
  } else {
    splitProseBlock(ctx);
  }
}

function focusNeighborOrNew(store, noteId, blocks, prev) {
  if (prev && TEXTUAL_KINDS.has(prev.kind)) {
    focusBlockAt(store, prev.id, blockRaw(prev).length);
    return;
  }
  if (prev) {
    focusBlockAt(store, prev.id, 0);
    return;
  }
  const para = blocks[0] || insertParagraphAfter(store, noteId, null);
  if (para) {
    focusBlockAt(store, para.id, 0);
  }
}

function mergeIntoPrevProse(ctx) {
  const prevText = blockRaw(ctx.prev);
  const seam = prevText.length;
  ctx.store.updateBlockByNote(
    ctx.noteId, ctx.prev.id, { text: prevText + ctx.text }, '合并段落'
  );
  ctx.store.removeEmptyBlock(ctx.noteId, ctx.blk.id, '合并段落');
  focusBlockAt(ctx.store, ctx.prev.id, seam);
}

export function handleBackspaceAtStart(store, ta, noteId) {
  const note = store.noteById(noteId);
  const { blocks, idx, blk } = findBlock(note, ta.dataset.editBlock);
  if (!blk) {
    return false;
  }
  const prev = blocks[idx - 1];
  if (!ta.value && blocks.length <= 1) {
    return true;
  }
  if (!ta.value) {
    playTactileCue(store, 'delete');
    store.removeEmptyBlock(noteId, blk.id);
    focusNeighborOrNew(store, noteId, note.blocks, prev);
    return true;
  }
  if (prev?.kind === 'divider') {
    store.removeEmptyBlock(noteId, prev.id, '删除分割线');
    return true;
  }
  if (prev && PROSE_KINDS.has(prev.kind) && PROSE_KINDS.has(blk.kind)) {
    mergeIntoPrevProse({ store, noteId, blk, prev, text: ta.value });
    return true;
  }
  return false;
}

export function moveCaretVertically(store, ta, noteId, dir) {
  const note = store.noteById(noteId);
  const { blocks, idx, blk } = findBlock(note, ta.dataset.editBlock);
  const target = blocks[idx + dir];
  if (!blk || !target || !TEXTUAL_KINDS.has(target.kind)) {
    return;
  }
  const offset = dir < 0 ? blockRaw(target).length : 0;
  if (blockRaw(blk) !== ta.value) {
    saveBlockQuiet(store, noteId, blk.id, ta.value);
  }
  focusBlockAt(store, target.id, offset);
}
