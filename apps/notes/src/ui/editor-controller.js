import { uid } from '../domain/blocks.js';
import { matchMarkdownShortcut } from '../domain/commands.js';
import {
  autoResizeTextarea,
  focusBlockAt,
  insertParagraphAfter,
  isCaretAtVisualEdge
} from './block-caret.js';
import { splitListBlock } from './list-editing.js';
import { pasteProseBlocks } from './paste-blocks.js';
import { playTactileCue } from './tactile.js';

export { autoResizeTextarea, focusBlockAt, insertParagraphAfter };

const PARAGRAPH = 'paragraph';
const PROSE_KINDS = new Set([
  PARAGRAPH, 'heading', 'quote', 'callout', 'entry_stamp'
]);
const TEXTUAL_KINDS = new Set([
  ...PROSE_KINDS, 'list', 'code', 'math', 'diagram'
]);

function findBlock(note, bid) {
  const blocks = note?.blocks || [];
  const idx = blocks.findIndex((b) => b.id === bid);
  return { blocks, idx, blk: idx >= 0 ? blocks[idx] : null };
}

function blockRaw(blk) {
  return blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
}

function saveBlockQuiet(store, noteId, bid, rawText) {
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

function handleEnterInBlock(ctx) {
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

function handleBackspaceAtStart(store, ta, noteId) {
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

function moveCaretVertically(store, ta, noteId, dir) {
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

export class EditorTypingController {
  constructor(store, popover) {
    this.store = store;
    this.popover = popover;
    this.composing = false;
    this.saveTimer = null;
    this.pendingBlockId = null;
    this.lastCompositionEnd = 0;
  }

  justFinishedComposition() {
    return Date.now() - this.lastCompositionEnd < 80;
  }

  flushPending(blockId = null) {
    if (blockId && this.pendingBlockId && this.pendingBlockId !== blockId) {
      return;
    }
    if (this.saveTimer) {
      globalThis.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.pendingBlockId = null;
    }
  }

  toggleInlineMark(ta, mark) {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = ta.value.slice(start, end);
    const wrapped = sel ? `${mark}${sel}${mark}` : `${mark}${mark}`;
    ta.value = ta.value.slice(0, start) + wrapped + ta.value.slice(end);
    const caret = sel ? end + mark.length * 2 : start + mark.length;
    ta.setSelectionRange(sel ? start + mark.length : caret, caret);
    this.onInput(ta);
  }

  handlePaste(ta, plain) {
    const noteId = ta.dataset.editNote;
    const bid = ta.dataset.editBlock;
    const { blk } = findBlock(this.store.noteById(noteId), bid);
    const clean = String(plain || '').replace(/\r\n?/g, '\n');
    const ctx = { store: this.store, ta, blk, noteId, clean };
    const handled = pasteProseBlocks(ctx);
    if (handled) {
      this.flushPending();
    }
    return handled;
  }

  scheduleSave(ta) {
    this.flushPending();
    const noteId = ta.dataset.editNote;
    const bid = ta.dataset.editBlock;
    const val = ta.value;
    this.pendingBlockId = bid;
    this.saveTimer = globalThis.setTimeout(() => {
      this.saveTimer = null;
      this.pendingBlockId = null;
      if (!this.composing) {
        saveBlockQuiet(this.store, noteId, bid, val);
      }
    }, 700);
  }

  flushActive(ta) {
    this.flushPending();
    if (ta?.dataset?.editBlock && ta.value !== undefined) {
      saveBlockQuiet(
        this.store, ta.dataset.editNote, ta.dataset.editBlock, ta.value
      );
    }
  }

  tryShortcut(ta, blk, noteId, bid) {
    if (!blk || blk.kind !== PARAGRAPH) {
      return false;
    }
    const shortcut = matchMarkdownShortcut(ta.value);
    if (!shortcut) {
      return false;
    }
    this.flushPending();
    playTactileCue(this.store, 'complete');
    this.store.updateBlockByNote(
      noteId, bid, shortcut, 'Markdown 快捷转换'
    );
    focusBlockAt(this.store, bid, (shortcut.text || '').length);
    return true;
  }

  onInput(ta, ev = null) {
    autoResizeTextarea(ta);
    if (ev?.isComposing) {
      return;
    }
    this.composing = false;
    if (ev?.type === 'compositionend') {
      this.lastCompositionEnd = Date.now();
    }
    const noteId = ta.dataset.editNote;
    const bid = ta.dataset.editBlock;
    const { blk } = findBlock(this.store.noteById(noteId), bid);
    this.store.stageBlockText(noteId, bid, ta.value);
    const canTransform = ev?.type !== 'compositionend';
    if (canTransform && this.tryShortcut(ta, blk, noteId, bid)) {
      return;
    }
    this.popover?.sync(ta);
    this.scheduleSave(ta);
  }

  trySplitOnEnter(ev, ctx) {
    const plainEnter =
      ev.key === 'Enter' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey;
    if (!plainEnter) {
      return false;
    }
    if (this.justFinishedComposition()) {
      ev.preventDefault();
      return true;
    }
    if (!PROSE_KINDS.has(ctx.blk.kind) && ctx.blk.kind !== 'list') {
      return false;
    }
    ev.preventDefault();
    this.flushPending();
    handleEnterInBlock(ctx);
    return true;
  }

  handleSpecialKeys(ev, ta, noteId, blk) {
    const ctx = { store: this.store, typing: this, ta, noteId, blk };
    if (this.trySplitOnEnter(ev, ctx)) {
      return;
    }
    const atStart = ta.selectionStart === 0 && ta.selectionEnd === 0;
    if (ev.key === 'Backspace' && atStart) {
      if (handleBackspaceAtStart(this.store, ta, noteId)) {
        ev.preventDefault();
      }
      return;
    }
    this.handleArrow(ev, ta, noteId);
  }

  handleArrow(ev, ta, noteId) {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') {
      return;
    }
    const isUp = ev.key === 'ArrowUp';
    if (isCaretAtVisualEdge(ta, isUp)) {
      ev.preventDefault();
      moveCaretVertically(this.store, ta, noteId, isUp ? -1 : 1);
    }
  }

  handleFormatShortcut(ev, ta) {
    if (!(ev.metaKey || ev.ctrlKey) || ev.altKey) {
      return false;
    }
    const key = ev.key.toLowerCase();
    if (key !== 'b' && key !== 'i') {
      return false;
    }
    ev.preventDefault();
    this.toggleInlineMark(ta, key === 'b' ? '**' : '*');
    return true;
  }

  handleKeydown(ev, ta) {
    if (ev.isComposing || ev.keyCode === 229) {
      return;
    }
    this.composing = false;
    if (this.popover.handleKeydown(ev, ta)) {
      return;
    }
    if (this.handleFormatShortcut(ev, ta)) {
      return;
    }
    const noteId = ta.dataset.editNote;
    const note = this.store.noteById(noteId);
    const { blk } = findBlock(note, ta.dataset.editBlock);
    if (blk) {
      this.handleSpecialKeys(ev, ta, noteId, blk);
    }
  }
}

export function focusTailParagraph(store) {
  const note = store.activeNote();
  if (!note || note.write_policy === 'locked') {
    return;
  }
  const blocks = note.blocks || [];
  const last = blocks[blocks.length - 1];
  if (last && last.kind === PARAGRAPH && !last.text) {
    focusBlockAt(store, last.id, 0);
    return;
  }
  const created = insertParagraphAfter(store, note.note_id, last?.id);
  if (created) {
    focusBlockAt(store, created.id, 0);
  }
}
