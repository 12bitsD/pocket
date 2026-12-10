import { buildCommandBlock } from '../domain/commands.js';
import { localIsoDate, resolveEventWindow } from '../domain/events-view.js';
import { fetchEventsWindow } from '../state/notes-live.js';
import { autoResizeTextarea } from './editor-controller.js';
import { openImagePicker } from './media-capture.js';

function refreshEventsIfNeeded(store, props) {
  const win = resolveEventWindow(props, localIsoDate());
  const end = localIsoDate(7, new Date(`${win.end}T00:00:00`));
  fetchEventsWindow(store, win.start, end);
}

function replaceTriggerText(field, trig, insert) {
  const caret = field.selectionStart ?? field.value.length;
  const next =
    field.value.slice(0, trig.start) + insert + field.value.slice(caret);
  const pos = trig.start + insert.length;
  field.value = next;
  field.setSelectionRange(pos, pos);
  return next;
}

function cleanTriggerInBlock(ctx) {
  const noteId = ctx.field.dataset?.editNote;
  const bid = ctx.field.dataset?.editBlock;
  if (!bid) {
    return ctx.field.value;
  }
  ctx.typing?.flushPending(bid);
  const blk = (ctx.store.noteById(noteId)?.blocks || []).find(
    (b) => b.id === bid
  );
  const raw = blk ? blk.text || '' : ctx.field.value;
  const caret = Math.min(
    ctx.field.selectionStart ?? raw.length,
    raw.length
  );
  const cleaned = (
    raw.slice(0, ctx.trig.start) + raw.slice(caret)
  ).trim();
  ctx.field.value = cleaned;
  ctx.store.stageBlockText(noteId, bid, cleaned);
  return cleaned;
}

function commitPlacedBlock(store, targetId, spec) {
  if (spec.needsFollowUp || !targetId) {
    store.ui.editingBlockId = null;
    store.emitUi();
    return;
  }
  const raw = spec.block.text || spec.block.content || '';
  store.ui.editingBlockId = targetId;
  store.ui.caretTarget = { blockId: targetId, offset: raw.length };
  store.emitUi();
}

function isBlankBlockTarget(current, cleaned) {
  return Boolean(
    current && !cleaned && !(current.text || current.content)
  );
}

function placeCommandBlock(ctx, spec) {
  const store = ctx.store;
  const note = store.activeNote();
  if (!note) {
    return;
  }
  const bid = ctx.field.dataset?.editBlock;
  const noteId = ctx.field.dataset?.editNote || note.note_id;
  const blocks = store.noteById(noteId)?.blocks || [];
  const current = blocks.find((b) => b.id === bid);
  const msg = `插入 ${spec.block.kind}`;
  let targetId = bid;
  if (isBlankBlockTarget(current, cleanTriggerInBlock(ctx))) {
    store.updateBlockByNote(noteId, bid, spec.block, msg);
  } else {
    const lastId = blocks[blocks.length - 1]?.id;
    const created = store.insertBlockAfter(
      noteId, current?.id || lastId, spec.block, msg
    );
    targetId = created?.id || bid;
  }
  commitPlacedBlock(store, targetId, spec);
}

function applySlashPick(ctx) {
  if (ctx.item.id === 'image' || ctx.item.id === 'audio') {
    cleanTriggerInBlock(ctx);
    if (ctx.item.id === 'image') {
      openImagePicker(ctx.store);
    } else {
      ctx.voice.toggle();
    }
    return;
  }
  const spec = buildCommandBlock(ctx.item.id);
  if (!spec) {
    return;
  }
  placeCommandBlock(ctx, spec);
  if (spec.block.kind === 'events') {
    refreshEventsIfNeeded(ctx.store, spec.block.props);
  }
}

function placeMentionBlock(ctx, block, message) {
  const noteId = ctx.field.dataset?.editNote || ctx.store.activeNote()?.note_id;
  const bid = ctx.field.dataset?.editBlock;
  const cleaned = cleanTriggerInBlock(ctx);
  const current = (ctx.store.noteById(noteId)?.blocks || []).find(
    (b) => b.id === bid
  );
  if (isBlankBlockTarget(current, cleaned)) {
    ctx.store.updateBlockByNote(noteId, bid, block, message);
  } else {
    ctx.store.insertBlockAfter(noteId, bid, block, message);
  }
  ctx.store.ui.editingBlockId = null;
  ctx.store.emitUi();
}

function insertEventReference(ctx, eventId) {
  const props = { range: 'single', event_id: eventId };
  placeMentionBlock(
    ctx,
    { kind: 'events', width: 'outset', text: '关联日程', props },
    '关联日程'
  );
  refreshEventsIfNeeded(ctx.store, props);
}

function insertPaperReference(ctx, noteId) {
  const target = ctx.store.noteById(noteId);
  if (!target) {
    return;
  }
  placeMentionBlock(
    ctx,
    {
      kind: 'pocket_ref',
      text: target.title || 'Paper',
      props: {
        entity_kind: 'note',
        entity_id: target.note_id,
        meta: target.collection || 'Paper'
      }
    },
    '引用 Paper'
  );
}

function applyMentionPick(ctx) {
  if (ctx.item.eventId || ctx.item.noteId) {
    if (ctx.item.eventId) {
      insertEventReference(ctx, ctx.item.eventId);
    } else {
      insertPaperReference(ctx, ctx.item.noteId);
    }
    return;
  }
  const insert = ctx.item.insert || `${ctx.item.label} `;
  replaceTriggerText(ctx.field, ctx.trig, insert);
  ctx.field.dispatchEvent(new Event('input', { bubbles: true }));
  if (ctx.field.tagName === 'TEXTAREA') {
    autoResizeTextarea(ctx.field);
  }
}

export function applyCommandPick(store, voice, typing = null) {
  return ({ item, field, trig }) => {
    const ctx = { store, voice, typing, item, field, trig };
    if (item.kind === 'mention') {
      applyMentionPick(ctx);
    } else {
      applySlashPick(ctx);
    }
  };
}
