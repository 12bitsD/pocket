import {
  autoResizeTextarea,
  focusBlockAt,
  insertParagraphAfter
} from './block-caret.js';

const EMPTY_ITEM_RE = /^\s*(?:[-*+](?:\s+\[[ xX]\])?|\d+\.)\s*$/;

function nextListPrefix(line) {
  const m = /^(\s*)([-*+]|\d+\.)(\s+(?:\[[ xX]\]\s+)?)/.exec(line);
  if (!m) {
    return '- ';
  }
  const ordered = /^\d+\.$/.test(m[2]);
  const marker = ordered ? `${Number(m[2].slice(0, -1)) + 1}.` : '-';
  const task = m[3].includes('[') ? ' [ ] ' : ' ';
  return `${m[1]}${marker}${task}`;
}

export function renumberOrderedList(text) {
  let n = 0;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*\d+\.\s+/.test(line)) {
        n += 1;
        return line.replace(/^(\s*)\d+\./, `$1${n}.`);
      }
      n = 0;
      return line;
    })
    .join('\n');
}

function exitList(ctx, lineStart, lineEnd) {
  const val = ctx.ta.value;
  const rest = val.slice(lineEnd).trim();
  const head = val.slice(0, lineStart).trim();
  const bid = ctx.blk.id;
  if (head) {
    const cleanHead = renumberOrderedList(head);
    ctx.store.updateBlockByNote(ctx.noteId, bid, { text: cleanHead }, '结束列表');
  } else {
    ctx.store.removeEmptyBlock(ctx.noteId, bid, '结束列表');
  }
  const para = insertParagraphAfter(ctx.store, ctx.noteId, bid);
  if (rest && para) {
    ctx.store.insertBlockAfter(
      ctx.noteId, para.id,
      { kind: 'list', text: renumberOrderedList(rest) }, '拆分列表'
    );
  }
  if (para) {
    focusBlockAt(ctx.store, para.id, 0);
  }
}

export function splitListBlock(ctx) {
  const val = ctx.ta.value;
  const caret = ctx.ta.selectionStart;
  const lineStart = val.lastIndexOf('\n', caret - 1) + 1;
  const nl = val.indexOf('\n', caret);
  const lineEnd = nl < 0 ? val.length : nl;
  const line = val.slice(lineStart, lineEnd);
  if (EMPTY_ITEM_RE.test(line)) {
    exitList(ctx, lineStart, lineEnd);
    return;
  }
  const prefix = nextListPrefix(line);
  const raw = `${val.slice(0, caret)}\n${prefix}${val.slice(caret)}`;
  const nextVal = prefix.trim().endsWith('.') ? renumberOrderedList(raw) : raw;
  ctx.store.stageBlockText(ctx.noteId, ctx.blk.id, nextVal);
  ctx.ta.value = nextVal;
  const pos = caret + 1 + prefix.length;
  ctx.ta.setSelectionRange(pos, pos);
  autoResizeTextarea(ctx.ta);
}
