import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  applySafeAreaVars,
  bindMobileRuntime,
  openSharedText
} from '../src/state/app-update.js';
import { NotesStore } from '../src/state/store.js';
import { bindShellEvents } from '../src/ui/shell-events.js';

function readRepoFile(rel) {
  return readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');
}

function fakeDoc() {
  const props = new Map();
  return {
    props,
    documentElement: {
      style: { setProperty: (k, v) => props.set(k, v) }
    }
  };
}

test('Native safe-area vars and Android share intake work end to end', () => {
  const doc = fakeDoc();
  applySafeAreaVars(doc, { top: 44, bottom: 24, keyboard: 300 });
  assert.equal(doc.props.get('--safe-top'), '44px');
  assert.equal(doc.props.get('--safe-keyboard'), '300px');

  const store = new NotesStore();
  const listeners = new Map();
  const win = {
    __pocketNotesSharedText: '共享标题\n这是从微信分享过来的研究片段。',
    addEventListener: (k, fn) => listeners.set(k, fn)
  };
  bindMobileRuntime(store, doc, win);
  assert.equal(store.ui.view, 'editor');
  assert.equal(store.activeNote().title, '共享标题');
  assert.match(store.activeNote().blocks[0].text, /研究片段/);

  listeners.get('pocket-insets-changed')({ detail: { top: 38 } });
  assert.equal(doc.props.get('--safe-top'), '38px');
  assert.equal(openSharedText(store, '   '), false);
});

test('Android back steps from editor to Papers home before exiting', () => {
  const store = new NotesStore();
  const noopRoot = { addEventListener() {} };
  const prevAdd = globalThis.addEventListener;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.addEventListener = () => {};
  globalThis.window = { addEventListener() {} };
  const hostEl = { innerHTML: '', addEventListener() {}, isConnected: true };
  globalThis.document = {
    getElementById: () => hostEl,
    createElement: () => ({ ...hostEl }),
    body: { appendChild() {} }
  };
  try {
    bindShellEvents(noopRoot, store, () => {});
    const doc = store.createDoc('测试返回', '随笔');
    assert.equal(store.ui.view, 'editor');
    assert.equal(globalThis.__pocketNotesHandleBack(), true);
    assert.equal(store.ui.editingBlockId, null);
    assert.equal(globalThis.__pocketNotesHandleBack(), true);
    assert.equal(store.ui.view, 'home');

    store.setPaperFilter({ tag: 'ai' });
    assert.equal(globalThis.__pocketNotesHandleBack(), true);
    assert.equal(store.ui.paperFilter.tag, '');
    assert.equal(globalThis.__pocketNotesHandleBack(), false);
    assert.ok(doc.note_id);
  } finally {
    globalThis.addEventListener = prevAdd;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Mobile client hard gates: <20MB cap, insets, fonts, keyboard', () => {
  const buildSh = readRepoFile('scripts/build-android-apk.sh');
  const cap = Number(/MAX_APK_BYTES=(\d+)/.exec(buildSh)[1]);
  assert.ok(cap > 0 && cap < 20_000_000);

  const ktDir = 'apps/notes/android/app/src/main/java/com/pocket/notes';
  const installer = readRepoFile(`${ktDir}/AppUpdateInstaller.kt`);
  assert.match(installer, /MAX_APK_BYTES = 20L \* 1024L \* 1024L/);
  const mainKt = readRepoFile(`${ktDir}/MainActivity.kt`);
  assert.match(mainKt, /SystemBarInsetBridge\.attach/);
  assert.match(mainKt, /Intent\.ACTION_SEND/);

  const papersCss = readRepoFile('apps/notes/src/styles/papers.css');
  assert.match(papersCss, /--safe-keyboard/);
  assert.match(papersCss, /text-size-adjust: 100%/);
  const themesCss = readRepoFile('packages/design-system/notes-themes.css');
  assert.match(themesCss, /Noto Serif SC/);
});
