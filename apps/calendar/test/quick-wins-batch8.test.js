import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { refreshMonthRangeAction } from '../src/state/store-actions.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import { maybeNotifyWebReminder } from '../src/ui/power-actions.js';
import { renderTodoView } from '../src/ui/todo-view.js';
import { renderSettingsView } from '../src/ui/settings-view.js';

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = {
    ...store.getState(),
    masterEvents: [], todayEvents: [], monthEvents: [], todos: [], agents: [],
    ...patch
  };
  store.destroy();
  return st;
}

test('month cells encode alarm dots and ring unselected today', () => {
  const st = makeState({
    page: 'month',
    selectedDate: '2026-12-08',
    monthEvents: [{
      event_id: 'a1', instance_date: '2026-12-07',
      start_hhmm: '09:00', end_hhmm: '10:00',
      title: '强提醒', reminder_policy: 'alarm'
    }]
  });
  const html = renderMonthView(st, false, '', {});
  assert.match(html, /cal-cell today/);
  const css = readFileSync(
    new URL('../../../packages/design-system/terminal.css', import.meta.url),
    'utf8'
  );
  const ringRe = /\.cal-cell\.today:not\(\[aria-selected="true"\]\) \.cal-num/;
  assert.match(css, ringRe);
  assert.match(css, /\.cal-dots i\.strong\s*\{[^}]*border-radius:\s*1px/);
});

test('in-flight month range fetches are deduplicated', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const ctx = {
    sessionAbort: new AbortController(),
    state: {
      ...makeState(),
      mode: 'cloud',
      connectionStatus: 'online',
      identity: { kind: 'device', scopes: ['*'], source: 'local' }
    },
    clock: () => new Date(2026, 11, 7, 9, 0, 0),
    notify() {},
    client: {
      callRpc: async () => {
        calls += 1;
        await gate;
        return { events: [] };
      }
    }
  };
  const p1 = refreshMonthRangeAction(ctx, { year: 2026, month: 11 });
  const p2 = refreshMonthRangeAction(ctx, { year: 2026, month: 11 });
  release();
  await Promise.all([p1, p2]);
  assert.equal(calls, 1, 'identical in-flight month shares one RPC');
});

test('todo view shows clear-input, clear-filter, and deadline prefix', () => {
  const st = makeState({
    todos: [
      {
        todo_id: 'p1', text: '交稿', assignee: 'none',
        once_date: '2026-12-10', done: false, tags: ['工作']
      }
    ]
  });
  const composer = { expanded: true, text: '草稿', target: 'none' };
  const html = renderTodoView(st, composer, { todoTagFilter: '工作' }, {});
  assert.ok(html.includes('data-clear-composer'));
  assert.match(html, /#工作 1[^<]*✕|data-filter-tag=""[^>]*aria-label="清除筛选"/);
  assert.ok(html.includes('截止 12-10'));
});

test('detail auto-links feishu meeting URLs and offers summary copy', () => {
  const st = makeState();
  const ev = {
    event_id: 'f1', event_date: '2026-12-07', instance_date: '2026-12-07',
    start_hhmm: '10:00', end_hhmm: '11:00', title: '周会',
    location: 'https://vc.feishu.cn/j/123456'
  };
  const evHtml = buildItemDetailHtml('event', ev, st, {});
  assert.match(evHtml, /<a [^>]*href="https:\/\/vc\.feishu\.cn\/j\/123456"/);
  const td = {
    todo_id: 't1', text: '汇总', assignee: '@bot',
    schedule_kind: 'daily', time_hhmm: '09:00', enabled: true,
    result_summary: '要点一\n要点二'
  };
  const tdHtml = buildItemDetailHtml('todo', td, st, {});
  assert.ok(tdHtml.includes('data-copy-summary'));
});

test('web notification fires once per upcoming notify event', () => {
  const shown = [];
  const sent = new Set();
  const notifyStub = class {
    static permission = 'granted';
    constructor(title, opts) {
      shown.push([title, opts.body]);
    }
  };
  const st = makeState({
    todayEvents: [{
      event_id: 'n1', instance_date: '2026-12-07',
      start_hhmm: '09:10', end_hhmm: '10:00', title: '评审',
      reminder_policy: 'notify', reminder_offset_minutes: 10
    }]
  });
  const nowMs = Date.parse('2026-12-07T09:00:10');
  maybeNotifyWebReminder(st, nowMs, sent, notifyStub);
  maybeNotifyWebReminder(st, nowMs + 1000, sent, notifyStub);
  assert.equal(shown.length, 1, 'deduplicated per occurrence');
  assert.equal(shown[0][0], '评审');
});

test('settings has demo reset, agent re-enable, release fallback', () => {
  const bot = {
    agent_id: '@bot', name: 'Bot', active: false, endpoint_url: 'https://a.b/c'
  };
  const st = makeState({
    isNativeAndroid: true,
    baseUrl: 'https://pocket.example.com',
    appUpdate: { version_name: '0.2.9', download_path: '/v1/app/download' },
    agents: [bot]
  });
  const html = renderSettingsView(st, { openFolds: new Set(['data']) });
  assert.ok(html.includes('data-reset-demo'));
  assert.ok(html.includes('data-edit-agent="@bot"'));
  assert.ok(html.includes('data-open-release'));
});

test('ringing title clamps to 3 lines and styles handle cutout', () => {
  const ktUrl = new URL(
    '../android/app/src/main/java/com/pocket/calendar/RingingActivity.kt',
    import.meta.url
  );
  const kt = readFileSync(ktUrl, 'utf8');
  assert.match(kt, /maxLines\s*=\s*3/);
  const styles = readFileSync(
    new URL('../android/app/src/main/res/values/styles.xml', import.meta.url),
    'utf8'
  );
  assert.match(styles, /windowLayoutInDisplayCutoutMode/);
});
