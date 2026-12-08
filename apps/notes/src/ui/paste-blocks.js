import { focusBlockAt } from './block-caret.js';

const PASTE_SPLITTABLE = new Set([
  'paragraph', 'heading', 'quote', 'callout'
]);

function pasteAsList(ctx) {
  const before = ctx.ta.value.slice(0, ctx.ta.selectionStart);
  const after = ctx.ta.value.slice(ctx.ta.selectionEnd);
  const head = before ? `${before}\n` : '';
  const tail = after ? `\n${after}` : '';
  const body = ctx.clean.trim();
  const text = `${head}${body}${tail}`;
  ctx.store.updateBlockByNote(
    ctx.noteId, ctx.blk.id, { kind: 'list', text }, '粘贴列表'
  );
  focusBlockAt(ctx.store, ctx.blk.id, head.length + body.length);
  return true;
}

function canSplitProse(blk, clean) {
  return Boolean(
    clean.includes('\n') && blk && PASTE_SPLITTABLE.has(blk.kind)
  );
}

export function pasteProseBlocks(ctx) {
  if (!canSplitProse(ctx.blk, ctx.clean)) {
    return false;
  }
  const lines = ctx.clean.split('\n').filter((l) => l.trim());
  if (lines.length > 1 && lines.every((l) => /^\s*[-*+]\s+/.test(l))) {
    return pasteAsList(ctx);
  }
  const before = ctx.ta.value.slice(0, ctx.ta.selectionStart);
  const after = ctx.ta.value.slice(ctx.ta.selectionEnd);
  const paras = ctx.clean.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const first = before + (paras.shift() || '');
  const tailText = (paras.pop() || '') + after;
  ctx.store.updateBlockByNote(
    ctx.noteId, ctx.blk.id, { text: first }, '粘贴分段'
  );
  let cursorId = ctx.blk.id;
  for (const mid of paras) {
    const created = ctx.store.insertBlockAfter(
      ctx.noteId, cursorId, { kind: 'paragraph', text: mid }, '粘贴分段'
    );
    cursorId = created?.id || cursorId;
  }
  const tail = ctx.store.insertBlockAfter(
    ctx.noteId, cursorId, { kind: 'paragraph', text: tailText }, '粘贴分段'
  );
  if (tail) {
    focusBlockAt(ctx.store, tail.id, tailText.length - after.length);
  }
  return true;
}
