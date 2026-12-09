import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  cleanInlineTokens,
  parseInlineTokens,
  validateComposerDraft
} from '../src/domain/todo-model.js';
import { formatLunarShort } from '../src/domain/schedule-tools.js';
import { closeFormDialog, openFormDialog } from '../src/ui/dialogs.js';
import { getSafeLocalStorage } from '../src/ui/extra-handlers.js';
import { setShellInert } from '../src/ui/mobile-ux.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const mainActivity = readFileSync(
  new URL(
    '../android/app/src/main/java/com/pocket/calendar/SystemBarInsetBridge.kt',
    import.meta.url
  ),
  'utf8'
);

test('inline token parser avoids regex lookbehind and keeps boundaries', () => {
  const src = readFileSync(
    new URL('../src/domain/todo-inline-parser.js', import.meta.url),
    'utf8'
  );
  assert.equal(src.includes('(?<!'), false);
  assert.deepEqual(parseInlineTokens('提醒@me 07:30 开会', []), {
    target: '@me', time: '07:30'
  });
  assert.equal(parseInlineTokens('联系 ops@me.com', []).target, null);
  assert.equal(cleanInlineTokens('提醒@me 07:30 #工作', []), '提醒');
  assert.equal(
    validateComposerDraft('联系 a@b.com @unknown', { target: 'none' }, {
      agents: [], todayIso: '2026-12-09', nowHhmm: '08:00'
    }),
    '未找到该 Agent：@unknown，请先在设置中绑定'
  );
});

test('safe area variables default to env() and Android injects insets', () => {
  assert.match(css, /var\(--safe-top\)/);
  assert.match(css, /var\(--safe-bottom\)/);
  assert.match(mainActivity, /setOnApplyWindowInsetsListener/);
  assert.match(mainActivity, /--native-inset-/);
});

test('text-size-adjust, vh fallbacks, and :has class fallbacks exist', () => {
  assert.match(css, /-webkit-text-size-adjust:\s*100%/);
  assert.match(css, /max-block-size:\s*min\(82vh, 640px\)/);
  assert.match(css, /\.hero\.has-fold/);
  assert.match(css, /\.todo-row\.is-expanded \.todo-title/);
  assert.match(css, /\.foreground-stack\.todo-stack/);
});

test('dialog fallback restores shell inert even without close event', () => {
  const topbar = {
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; }
  };
  const dialog = {
    attrs: { open: '' },
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; }
  };
  const form = { dataset: {}, innerHTML: '' };
  const doc = {
    body: { dataset: {} },
    querySelector(sel) {
      if (sel === '.topbar') {
        return topbar;
      }
      if (sel === '#form-dialog') {
        return dialog;
      }
      if (sel === '#active-form') {
        return form;
      }
      if (sel === '#dialog-title') {
        return { textContent: '' };
      }
      return null;
    }
  };
  const ui = { doc };
  openFormDialog(ui, {
    kind: 'action-sheet', title: '菜单', html: '<p>x</p>'
  });
  assert.equal(doc.body.dataset.dialogFallback, 'true');
  assert.equal(topbar.attrs['data-inert'], 'true');
  closeFormDialog(doc);
  assert.equal(doc.body.dataset.dialogFallback, undefined);
  assert.equal(topbar.attrs['data-inert'], undefined);
  assert.equal(dialog.attrs.open, undefined);
});

test('setShellInert sets inert and safe storage swallows errors', () => {
  const el = { inert: false };
  const doc = {
    querySelector: (s) => (s === '.topbar' ? el : null),
    defaultView: {
      HTMLElement: { prototype: { inert: false } },
      get localStorage() {
        throw new Error('SecurityError');
      }
    }
  };
  setShellInert(doc, true);
  assert.equal(el.inert, true);
  setShellInert(doc, false);
  assert.equal(el.inert, false);
  assert.equal(getSafeLocalStorage(doc), null);
});

test('lunar formatter caches dates and survives repeat calls', () => {
  const first = formatLunarShort('2026-12-09');
  assert.equal(formatLunarShort('2026-12-09'), first);
  assert.equal(formatLunarShort('2026-10-01'), '国庆');
  assert.equal(formatLunarShort('not-a-date'), '');
});
