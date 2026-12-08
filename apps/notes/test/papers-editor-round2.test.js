import test from 'node:test';
import assert from 'node:assert/strict';

import { filterSlashCommands } from '../src/domain/commands.js';
import { NotesStore } from '../src/state/store.js';
import { applyCommandPick } from '../src/ui/command-actions.js';
import { EditorTypingController } from '../src/ui/editor-controller.js';
import { splitListBlock } from '../src/ui/list-editing.js';

function makeTextarea(value, selection = 0) {
  return {
    value,
    selectionStart: selection,
    selectionEnd: selection,
    scrollHeight: 32,
    style: {},
    setSelectionRange(s, e) {
      this.selectionStart = s;
      this.selectionEnd = e;
    }
  };
}

function makeController(store) {
  return new EditorTypingController(store, {
    sync() {},
    close() {},
    isOpen: () => false,
    handleKeydown: () => false
  });
}

test('Backspace at paragraph start merges into previous prose block', () => {
  const store = new NotesStore();
  const doc = store.createDoc('合并测试', '随笔', [
    { id: 'b1', kind: 'paragraph', text: '前半句' },
    { id: 'b2', kind: 'paragraph', text: '后半句' }
  ]);
  const ctrl = makeController(store);
  const ta = makeTextarea('后半句', 0);
  ta.dataset = { editNote: doc.note_id, editBlock: 'b2' };
  ctrl.handleKeydown({ key: 'Backspace', preventDefault() {} }, ta);
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0].text, '前半句后半句');
  assert.deepEqual(store.ui.caretTarget, { blockId: 'b1', offset: 3 });

  const solo = makeTextarea('', 0);
  solo.dataset = { editNote: doc.note_id, editBlock: 'b1' };
  const ev = { key: 'Backspace', preventDefault() {} };
  ctrl.handleKeydown(ev, solo);
  assert.equal(doc.blocks.length, 1);
});

test('Ordered list increments and multi-line paste splits blocks', () => {
  const store = new NotesStore();
  const doc = store.createDoc('列表测试', '随笔', [
    { id: 'l1', kind: 'list', text: '1. 第一项' }
  ]);
  const ta = makeTextarea('1. 第一项', 6);
  splitListBlock({ ta, blk: doc.blocks[0], noteId: doc.note_id, store });
  assert.equal(ta.value, '1. 第一项\n2. ');

  const ctrl = makeController(store);
  const p = store.insertBlockAfter(
    doc.note_id, 'l1', { id: 'p1', kind: 'paragraph', text: '' }
  );
  const pta = makeTextarea('', 0);
  pta.dataset = { editNote: doc.note_id, editBlock: p.id };
  const handled = ctrl.handlePaste(pta, '第一段\n第二段\n第三段');
  assert.equal(handled, true);
  const texts = store.activeNote().blocks.map((b) => b.text);
  assert.deepEqual(texts.slice(1), ['第一段', '第二段', '第三段']);

  const bta = makeTextarea('核心观点', 2);
  bta.selectionEnd = 4;
  bta.dataset = { editNote: doc.note_id, editBlock: p.id };
  ctrl.toggleInlineMark(bta, '**');
  assert.equal(bta.value, '核心**观点**');
});

test('Slash pinyin initials match precisely and @ inserts in place', () => {
  assert.equal(filterSlashCommands('gs')[0].id, 'math');
  assert.equal(filterSlashCommands('db')[0].id, 'todo');
  assert.equal(filterSlashCommands('rc')[0].id, 'events');
  assert.equal(filterSlashCommands('ate').length, 0);

  const store = new NotesStore();
  const other = store.createDoc('被引用 Paper', '研究');
  const doc = store.createDoc('主文档', '随笔', [
    { id: 'a1', kind: 'paragraph', text: '上文' },
    { id: 'a2', kind: 'paragraph', text: '' },
    { id: 'a3', kind: 'paragraph', text: '下文' }
  ]);
  const field = makeTextarea('@被引用', 4);
  field.dataset = { editNote: doc.note_id, editBlock: 'a2' };
  const pick = applyCommandPick(store, { toggle() {} });
  pick({
    item: { kind: 'mention', noteId: other.note_id, label: other.title },
    field,
    trig: { trigger: '@', start: 0, query: '被引用' }
  });
  assert.equal(doc.blocks.length, 3);
  assert.equal(doc.blocks[1].kind, 'pocket_ref');
  assert.equal(doc.blocks[1].props.entity_id, other.note_id);
});
