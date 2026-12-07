import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { toMinutes } from '../src/domain/date-time.js';
import { createAppStore } from '../src/state/app-store.js';
import { handleDialogInput } from '../src/ui/dialog-handlers.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { renderSettingsView } from '../src/ui/settings-view.js';
import { buildExternalCalendarsFoldHtml } from '../src/ui/settings-sections.js';

const KT_ROOT = '../android/app/src/main/java/com/pocket/calendar/';

function readKt(name) {
  return readFileSync(new URL(KT_ROOT + name, import.meta.url), 'utf8');
}

test('Android screens use edge-to-edge without legacy bar colors', () => {
  const main = readKt('MainActivity.kt');
  const ringing = readKt('RingingActivity.kt');
  for (const src of [main, ringing]) {
    assert.match(
      src,
      /WindowCompat\.setDecorFitsSystemWindows\(window, false\)/
    );
    assert.equal(src.includes('window.statusBarColor ='), false);
    assert.equal(src.includes('window.navigationBarColor ='), false);
  }
  assert.match(ringing, /setOnApplyWindowInsetsListener/);
  assert.equal(ringing.includes('POCKET CLOCK'), false);
  assert.match(main, /isFinishing \|\| isDestroyed/);
});

test('default duration and reminder prefs flow into new event draft', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const html = renderSettingsView(store.getState(), {
    openFolds: new Set(),
    defaultDuration: 30,
    defaultReminder: 'none'
  });
  assert.ok(html.includes('data-set-duration="30"'));
  assert.ok(html.includes('data-set-default-reminder="none"'));
  assert.ok(html.includes('IBM Plex') && html.includes('自有服务器'));

  const st = {
    ...store.getState(),
    defaultDuration: 30,
    defaultReminder: 'none',
    masterEvents: []
  };
  const card = buildQuickCardModel(st, 'event', null);
  const span = toMinutes(card.draft.end) - toMinutes(card.draft.start);
  assert.equal(card.draft.reminder, 'none');
  assert.equal(span, 30);
  store.destroy();
});

test('feishu fold explains cloud prerequisite and folds roadmap noise', () => {
  const html = buildExternalCalendarsFoldHtml(
    { mode: 'demo', integrations: [] },
    new Set()
  );
  assert.ok(html.includes('需先连接云端'));
  assert.equal(html.includes('即将支持'), false);
});

test('agent id input normalizes case and spaces on the fly', () => {
  const input = { id: 'ag-id', value: '@Work Agent 2' };
  const form = {
    querySelector: () => null
  };
  handleDialogInput({ doc: { querySelector: () => form }, prefs: {} }, {
    target: input
  });
  assert.equal(input.value, '@work-agent-2');
});
