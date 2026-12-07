import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { replayEnterAnimation } from '../src/ui/dom-reconcile.js';
import {
  handleMenuKeyDown,
  syncMoreMenuDom
} from '../src/ui/extra-handlers.js';
import {
  closeTopOverlays,
  handleBrowserPopState,
  showToast,
  showUndoToast
} from '../src/ui/mobile-ux.js';
import { syncShellChrome } from '../src/ui/shell-chrome.js';
import { bindGlobalShortcuts } from '../src/ui/shortcuts.js';
import { buildMoreMenuHtml } from '../src/ui/underlay.js';

function makeClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    contains: (n) => set.has(n)
  };
}

function makeEl(tag = 'div') {
  return {
    tagName: tag.toUpperCase(),
    hidden: false,
    innerHTML: '',
    textContent: '',
    attrs: {},
    dataset: {},
    classList: makeClassList(),
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return this.attrs[k] ?? null;
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    focus() {
      this.focused = true;
    }
  };
}

test('peels one overlay layer at a time in strict priority order', () => {
  const createBtn = makeEl('button');
  const moreBtn = makeEl('button');
  const layer = makeEl();
  const form = makeEl('form');
  const qcLayer = { hidden: false };
  const els = {
    '#create-button': createBtn,
    '#more-button': moreBtn,
    '#more-menu': makeEl(),
    '#quick-card-layer': qcLayer,
    '#quick-card': form,
    '.topbar': makeEl(),
    '#content': makeEl()
  };
  let renders = 0;
  const ui = {
    doc: { querySelector: (s) => els[s] || null },
    menuOpen: true,
    expandedItemKey: 'event:ev1@2026-12-07',
    inlineEdit: { key: 'event:ev1', mode: 'time', wheelOpen: true, draft: {} },
    quickCard: { kind: 'event', editId: null, timeOpen: true, draft: {} },
    render: () => { renders += 1; }
  };

  assert.equal(closeTopOverlays(ui), true);
  assert.equal(ui.quickCard.timeOpen, false, 'first Esc closes inner wheel');
  assert.ok(ui.quickCard, 'quick card stays open');

  assert.equal(closeTopOverlays(ui), true);
  assert.equal(ui.quickCard, null, 'second Esc closes quick card');
  assert.equal(qcLayer.hidden, true);
  assert.equal(createBtn.focused, true, 'focus returns to create button');
  assert.ok(ui.inlineEdit, 'lower inline edit untouched');

  assert.equal(closeTopOverlays(ui), true);
  assert.equal(ui.inlineEdit.wheelOpen, false, 'third Esc closes inline wheel');
  assert.equal(closeTopOverlays(ui), true);
  assert.equal(ui.inlineEdit, null, 'fourth Esc closes inline editor');
  assert.ok(ui.expandedItemKey, 'detail stays expanded');

  assert.equal(closeTopOverlays(ui), true);
  assert.equal(ui.expandedItemKey, '', 'fifth Esc collapses detail');

  assert.equal(closeTopOverlays(ui), true);
  assert.equal(ui.menuOpen, false, 'sixth Esc closes more menu');
  assert.equal(moreBtn.focused, true, 'focus returns to more button');
  assert.equal(closeTopOverlays(ui), false);
  assert.equal(renders, 3);
});

test('browser popstate closes top overlay before changing page', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  store.setViewState({ page: 'month' });
  const pushed = [];
  const qcLayer = { hidden: false };
  const ui = {
    store,
    doc: {
      querySelector: (s) => (s === '#quick-card-layer' ? qcLayer : null),
      defaultView: {
        history: { pushState: (...args) => pushed.push(args[0]) }
      }
    },
    quickCard: { kind: 'event', editId: null, draft: {} },
    menuOpen: false,
    expandedItemKey: ''
  };
  assert.equal(handleBrowserPopState(ui, { page: 'agenda' }), true);
  assert.equal(ui.quickCard, null);
  assert.equal(store.getState().page, 'month', 'page preserved');
  assert.equal(pushed.length, 1, 're-pushes current page');

  assert.equal(handleBrowserPopState(ui, { page: 'agenda' }), false);
  assert.equal(store.getState().page, 'agenda');
  store.destroy();
});

test('more menu caches DOM and supports arrow-key navigation', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const html = buildMoreMenuHtml(
    { ...store.getState(), page: 'month', theme: 'white' }, {}
  );
  assert.ok(html.includes('role="menuitem"'));
  assert.ok(html.includes('<kbd>'));
  assert.ok(html.includes('纸面主题'));

  const menu = makeEl();
  const btn = makeEl('button');
  const ui = {
    doc: {
      querySelector: (s) => {
        if (s === '#more-menu') {
          return menu;
        }
        return s === '#more-button' ? btn : null;
      }
    },
    store,
    prefs: { monthExpanded: false },
    menuOpen: true
  };
  syncMoreMenuDom(ui);
  const firstHtml = menu.innerHTML;
  menu.innerHTML = 'sentinel';
  syncMoreMenuDom(ui);
  assert.equal(menu.innerHTML, 'sentinel', 'unchanged menu skips DOM rewrite');
  assert.ok(firstHtml.includes('role="menuitem"'));

  const items = [makeEl('button'), makeEl('button'), makeEl('button')];
  menu.querySelectorAll = (sel) => (sel === '[role="menuitem"]' ? items : []);
  const ev = { key: 'ArrowDown', target: items[0], preventDefault() {} };
  assert.equal(handleMenuKeyDown(ui, ev), true);
  assert.equal(items[1].focused, true);
  const upEv = { ...ev, key: 'ArrowUp', target: items[0] };
  assert.equal(handleMenuKeyDown(ui, upEv), true);
  assert.equal(items[2].focused, true, 'wraps to last item');
  store.destroy();
});

test('consecutive deletes merge undo actions and errors use alert role', () => {
  const textEl = makeEl('span');
  const undoBtn = makeEl('button');
  const timerEl = makeEl('i');
  const toast = {
    classList: makeClassList(),
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    querySelector(sel) {
      if (sel === '.toast-text') {
        return textEl;
      }
      if (sel === '[data-toast-undo]') {
        return undoBtn;
      }
      return sel === '.toast-timer' ? timerEl : null;
    }
  };
  const dialog = { open: false, querySelector: () => null };
  const ui = {
    doc: {
      querySelector: (s) => {
        if (s === '#toast') {
          return toast;
        }
        return s === '#form-dialog' ? dialog : null;
      }
    },
    undoStack: []
  };
  const restored = [];
  showUndoToast(ui, '已删除：晨会', () => restored.push('a'));
  assert.equal(undoBtn.hidden, false);
  showUndoToast(ui, '已删除：站会', () => restored.push('b'));
  assert.match(textEl.textContent, /2 项/);
  assert.equal(typeof ui.undoAction, 'function');

  ui.undoAction();
  assert.deepEqual(restored.sort(), ['a', 'b'], 'undo restores both items');
  assert.equal(ui.undoAction, null);

  showToast(ui, '该时间已过', { kind: 'error' });
  assert.equal(textEl.getAttribute('role'), 'alert');
  showToast(ui, '日程已保存');
  assert.equal(textEl.getAttribute('role'), 'status');
  clearTimeout(ui.toastTimer);
});

test('shell chrome syncs title, landmarks, shortcuts and origin nav', () => {
  const indexHtml = readFileSync(
    new URL('../index.html', import.meta.url), 'utf8'
  );
  assert.match(indexHtml, /id="content"[^>]*role="main"/);
  assert.match(indexHtml, /class="skip-link"/);
  assert.match(indexHtml, /id="more-menu"[^>]*role="menu"/);
  assert.match(indexHtml, /class="toast-text"[^>]*role="status"/);

  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  store.setViewState({ page: 'month', lastMainPage: 'month' });
  store.setViewState({ page: 'settings' });
  const nav = makeEl('nav');
  const navBtns = ['agenda', 'month', 'todo'].map((p) => {
    const b = makeEl('button');
    b.dataset.page = p;
    return b;
  });
  nav.querySelectorAll = (sel) => (sel === '[data-page]' ? navBtns : []);
  const docObj = { title: '' };
  const els = {
    '#header-status': makeEl(),
    '#page-title': makeEl('h1'),
    '#page-sub': makeEl(),
    '#create-button': makeEl('button'),
    '#back-button': makeEl('button'),
    '#more-button': makeEl('button'),
    '#more-menu': makeEl(),
    '#bottom-nav': nav,
    '#ascii-canvas': makeEl('pre')
  };
  const ui = {
    store,
    prefs: { monthExpanded: false },
    chromeCache: {},
    doc: {
      body: makeEl('body'),
      defaultView: docObj,
      querySelector: (s) => els[s] || null
    }
  };
  syncShellChrome(ui, store.getState());
  assert.equal(docObj.title, '设置 · Pocket Calendar');
  assert.equal(els['#create-button'].getAttribute('aria-keyshortcuts'), 'n');
  assert.equal(navBtns[1].getAttribute('data-origin-current'), 'true');
  store.destroy();
});

test('replayEnterAnimation only replays animations on content itself', () => {
  let replays = 0;
  const childAnim = { target: {}, cancel() {}, play() { replays += 1; } };
  const content = {
    classList: { contains: () => true, add() {} },
    getAnimations: () => [
      { target: content, cancel() {}, play() { replays += 1; } },
      childAnim
    ]
  };
  replayEnterAnimation(content, 'view-enter');
  assert.equal(replays, 1);
});

function makeShortcutHarness() {
  const listeners = {};
  const els = {
    '#form-dialog': { open: false },
    '#create-button': makeEl('button'),
    '#quick-card': {
      requestSubmit() {
        this.submitted = true;
      }
    },
    '#active-form': {
      requestSubmit() {
        this.submitted = true;
      }
    }
  };
  els['#create-button'].click = () => {
    els['#create-button'].clicked = true;
  };
  const ui = {
    doc: {
      querySelector: (s) => els[s] || null,
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      }
    },
    menuOpen: true,
    quickCard: null
  };
  bindGlobalShortcuts(ui, () => {});
  return { listeners, els, ui };
}

test('plain shortcuts are skipped while the more menu is open', () => {
  const { listeners, els, ui } = makeShortcutHarness();
  assert.equal(ui.menuOpen, true);
  const target = { closest: () => null };
  listeners.keydown({ key: 'n', target, preventDefault() {} });
  assert.equal(els['#create-button'].clicked, undefined);
});

test('Ctrl/Cmd+Enter submits the active quick card or dialog', () => {
  const { listeners, els, ui } = makeShortcutHarness();
  ui.menuOpen = false;
  ui.quickCard = { draft: {} };
  let prevented = false;
  listeners.keydown({
    key: 'Enter',
    ctrlKey: true,
    target: { closest: () => null },
    preventDefault() {
      prevented = true;
    }
  });
  assert.equal(els['#quick-card'].submitted, true);
  assert.equal(prevented, true);

  ui.quickCard = null;
  els['#form-dialog'].open = true;
  listeners.keydown({
    key: 'Enter',
    metaKey: true,
    target: { closest: () => null },
    preventDefault() {}
  });
  assert.equal(els['#active-form'].submitted, true);
});
