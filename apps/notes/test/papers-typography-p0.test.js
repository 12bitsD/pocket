import test from 'node:test';
import assert from 'node:assert/strict';

import { NotesStore } from '../src/state/store.js';
import { EditorTypingController } from '../src/ui/editor-controller.js';
import { handleFocusOut } from '../src/ui/form-handlers.js';
import { reconcileBlockRows } from '../src/ui/reconcile-blocks.js';

function makeTextarea(value, selection = 0) {
  return {
    value,
    selectionStart: selection,
    selectionEnd: selection,
    scrollHeight: 32,
    style: {},
    dataset: {},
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

class FakeRow {
  constructor(id, html) {
    this.dataset = { blockWrap: id };
    this.html = html;
    this.parent = null;
    this.nextElementSibling = null;
  }

  querySelector() {
    return null;
  }

  contains() {
    return false;
  }

  replaceWith(next) {
    const idx = this.parent ? this.parent.children.indexOf(this) : -1;
    if (idx >= 0) {
      this.parent.children.splice(idx, 1, next);
      next.parent = this.parent;
      next.nextElementSibling = this.nextElementSibling;
    }
  }

  remove() {
    const idx = this.parent ? this.parent.children.indexOf(this) : -1;
    if (idx >= 0) {
      this.parent.children.splice(idx, 1);
    }
  }
}

function makeContainer() {
  const box = {
    children: [],
    moves: 0,
    firstElementChild: null,
    syncLinks() {
      this.firstElementChild = this.children[0] || null;
      this.children.forEach((el, i) => {
        el.nextElementSibling = this.children[i + 1] || null;
      });
    },
    insertBefore(row, ref) {
      this.moves += 1;
      const old = this.children.indexOf(row);
      if (old >= 0) {
        this.children.splice(old, 1);
      }
      const at = ref ? this.children.indexOf(ref) : this.children.length;
      this.children.splice(at, 0, row);
      row.parent = this;
      this.syncLinks();
    }
  };
  return box;
}

test('reconcileBlockRows avoids no-op moves and tracks width/caption', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        set innerHTML(html) {
          const id = /data-block-wrap="([^"]+)"/.exec(html)[1];
          this.content = { firstElementChild: new FakeRow(id, html) };
        }
      };
    }
  };
  try {
    const box = makeContainer();
    const render = (b) =>
      `<div data-block-wrap="${b.id}" data-width="${b.width}">${b.caption || ''}:${b.text}</div>`;
    const blocks = [
      { id: 'a', kind: 'paragraph', width: 'body', text: '一' },
      { id: 'b', kind: 'media', width: 'outset', caption: '架构图', text: '' }
    ];
    reconcileBlockRows(box, blocks, render, null);
    box.syncLinks();
    const movesAfterMount = box.moves;
    reconcileBlockRows(box, blocks, render, null);
    assert.equal(box.moves, movesAfterMount);

    const updated = [
      blocks[0],
      { ...blocks[1], width: 'wide', caption: '新图注' }
    ];
    reconcileBlockRows(box, updated, render, null);
    assert.match(box.children[1].html, /data-width="wide"/);
    assert.match(box.children[1].html, /新图注/);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('fast A-to-B click persists A without stealing focus', async () => {
  const store = new NotesStore();
  store.updateCloud({ baseUrl: 'https://pocket.example.com' });
  const doc = store.createDoc('竞态测试', '随笔', [
    { id: 'a', kind: 'paragraph', text: '原文A' },
    { id: 'b', kind: 'paragraph', text: '原文B' }
  ]);
  const queueBefore = store.state.offlineQueue.length;
  const ctrl = makeController(store);
  const taA = makeTextarea('修改后的A', 5);
  taA.dataset = { editNote: doc.note_id, editBlock: 'a' };
  taA.isConnected = true;
  store.ui.editingBlockId = 'a';
  ctrl.onInput(taA);

  store.ui.editingBlockId = 'b';
  handleFocusOut({ target: taA }, store, ctrl);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(doc.blocks[0].text, '修改后的A');
  assert.equal(store.ui.editingBlockId, 'b');
  assert.equal(store.state.offlineQueue.length, queueBefore + 1);

  ctrl.flushPending();
});

test('debounced save persists even after editingBlockId moves on', async () => {
  const store = new NotesStore();
  store.updateCloud({ baseUrl: 'https://pocket.example.com' });
  const doc = store.createDoc('防抖测试', '随笔', [
    { id: 'a', kind: 'paragraph', text: '' }
  ]);
  const queueBefore = store.state.offlineQueue.length;
  const ctrl = makeController(store);
  const ta = makeTextarea('尚未失焦的输入', 7);
  ta.dataset = { editNote: doc.note_id, editBlock: 'a' };
  ctrl.onInput(ta);
  store.ui.editingBlockId = 'other';
  await new Promise((resolve) => setTimeout(resolve, 760));
  assert.equal(doc.blocks[0].text, '尚未失焦的输入');
  const queued = store.state.offlineQueue.length;
  assert.equal(queued, queueBefore + 1);
});

test('Tab indentation stages text and schedules persistence', async () => {
  const store = new NotesStore();
  store.updateCloud({ baseUrl: 'https://pocket.example.com' });
  const doc = store.createDoc('代码缩进', '随笔', [
    { id: 'c1', kind: 'code', text: 'return 1;' }
  ]);
  const queueBefore = store.state.offlineQueue.length;
  const ctrl = makeController(store);
  const ta = makeTextarea('return 1;', 0);
  ta.dataset = { editNote: doc.note_id, editBlock: 'c1' };
  ta.value = `  ${ta.value}`;
  ta.setSelectionRange(2, 2);
  ctrl.onInput(ta);
  await new Promise((resolve) => setTimeout(resolve, 760));
  assert.equal(doc.blocks[0].text, '  return 1;');
  assert.equal(store.state.offlineQueue.length, queueBefore + 1);
});

test('arrow navigation across blocks creates no commits or RPCs', () => {
  const store = new NotesStore();
  store.updateCloud({ baseUrl: 'https://pocket.example.com' });
  const doc = store.createDoc('方向键测试', '随笔', [
    { id: 'a', kind: 'paragraph', text: '第一行' },
    { id: 'b', kind: 'paragraph', text: '第二行' }
  ]);
  const commitsBefore = doc.commits.length;
  const queueBefore = store.state.offlineQueue.length;
  const ctrl = makeController(store);
  const ta = makeTextarea('第一行', 3);
  ta.dataset = { editNote: doc.note_id, editBlock: 'a' };
  ctrl.handleKeydown({ key: 'ArrowDown', preventDefault() {} }, ta);
  assert.equal(store.ui.editingBlockId, 'b');
  assert.equal(doc.commits.length, commitsBefore);
  assert.equal(store.state.offlineQueue.length, queueBefore);
});
