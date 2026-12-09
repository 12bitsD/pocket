import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  buildAgendaTimeSignature,
  syncAgendaMinuteDom
} from '../src/ui/agenda-clock.js';
import { bucketTodosByDate } from '../src/ui/agenda-month-view.js';
import { handleComposerInput } from '../src/ui/composer-handlers.js';
import { bindDialogBackdropAndSwipe } from '../src/ui/dialog-gestures.js';
import { bindPullToRefresh } from '../src/ui/gesture-actions.js';
import { handleQuickCardInputImpl } from '../src/ui/quick-card-input.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { todoAppliesOnDate } from '../src/domain/todo-model.js';
import { addDaysIso } from '../src/domain/date-time.js';

function createSyncBurstHarness() {
  const stats = { writes: 0, sock: null };
  const storage = {
    getItem: () => null,
    setItem: () => { stats.writes += 1; }
  };
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: url.includes('sync.bootstrap')
        ? {
          identity: { scopes: ['*'] }, latest_seq: 1,
          events: [], todos: [], agents: []
        }
        : {}
    })
  });
  class FakeWs {
    constructor() {
      this.l = {};
      stats.sock = this;
      queueMicrotask(() => this.l.open?.({}));
    }
    addEventListener(t, fn) { this.l[t] = fn; }
    send() {
      queueMicrotask(() => this.l.message?.({
        data: JSON.stringify({ type: 'HELLO_ACK', latest_seq: 1 })
      }));
    }
    close() {}
  }
  return { stats, storage, fetchImpl, FakeWs };
}

test('bursts of sync frames coalesce into one subscriber notification',
  async () => {
    const { stats, storage, fetchImpl, FakeWs } = createSyncBurstHarness();
    const store = createAppStore({
      storage, fetchImpl, WebSocketImpl: FakeWs
    });
    await store.connectCloud({ baseUrl: 'https://a.test', namespace: 'ns' });
    await new Promise((r) => setTimeout(r, 10));
    let notifications = 0;
    store.subscribe(() => { notifications += 1; });
    const beforeWrites = stats.writes;
    for (let seq = 2; seq <= 40; seq += 1) {
      stats.sock.l.message({
        data: JSON.stringify({
          type: 'SYNC_PUSH',
          seq,
          entity_type: 'todo',
          entity_id: `t${seq}`,
          action: 'upsert',
          payload: { todo_id: `t${seq}`, text: `任务${seq}`, revision: 1 }
        })
      });
    }
    assert.equal(notifications, 0, 'no synchronous storm');
    assert.equal(store.getState().todos.length, 39, 'state reads stay fresh');
    await Promise.resolve();
    assert.equal(notifications, 1, 'one batched render per microtask');
    assert.equal(stats.writes - beforeWrites, 1);
    store.destroy();
  });

test('native alarm sync skips unrelated page/status updates', async () => {
  let syncCalls = 0;
  const plugin = {
    checkPermissions: async () => ({ exactAlarm: true }),
    syncAlarms: async () => {
      syncCalls += 1;
      return { results: [] };
    },
    drainRingingEvents: async () => ({ events: [] }),
    consumeLaunchAction: async () => ({})
  };
  const store = createAppStore({
    isNativeAndroid: true,
    nativeAlarmPlugin: plugin,
    clock: () => new Date(2026, 11, 9, 12, 41)
  });
  await new Promise((r) => setTimeout(r, 10));
  const initial = syncCalls;
  store.setViewState({ page: 'month' });
  store.setViewState({ page: 'todo' });
  store.setTheme('black');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(syncCalls, initial);
  store.destroy();
});

test('IME composition never triggers token parsing or full re-render', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 9, 12, 41)
  });
  let renders = 0;
  const ui = {
    store,
    composer: { text: '', target: 'none', time: '08:00', schedule: '明天' },
    doc: { querySelector: () => null },
    render: () => { renders += 1; }
  };
  handleComposerInput(ui, {
    target: { id: 'quick-todo-input', value: '明天 @me ', selectionStart: 7 },
    isComposing: true
  });
  assert.equal(renders, 0);
  assert.equal(ui.composer.target, 'none', 'waits for compositionend');

  const card = buildQuickCardModel(store.getState(), 'todo', null, 'none');
  let refreshes = 0;
  const qcUi = {
    store,
    quickCard: card,
    doc: {
      querySelector: () => null,
      defaultView: { sessionStorage: null }
    }
  };
  handleQuickCardInputImpl(qcUi, {
    target: { name: 'title', value: '明天 09:00 ' },
    isComposing: true
  }, () => { refreshes += 1; });
  assert.equal(refreshes, 0);
  store.destroy();
});

test('pull-to-refresh ignores passive scrolls and resets on cancel', () => {
  const listeners = {};
  let mutations = 0;
  const content = {
    scrollTop: 120,
    dataset: {},
    style: {
      setProperty() { mutations += 1; },
      getPropertyValue: () => ''
    },
    addEventListener: (t, fn) => { listeners[t] = fn; }
  };
  const ui = { store: { getState: () => ({ page: 'agenda' }) } };
  bindPullToRefresh(content, ui, () => {});
  listeners.touchstart({ touches: [{ clientY: 100 }] });
  listeners.touchmove({ touches: [{ clientY: 160 }] });
  assert.equal(mutations, 0, 'scrolled content does not mutate pull styles');

  content.scrollTop = 0;
  listeners.touchstart({ touches: [{ clientY: 100 }] });
  listeners.touchmove({ touches: [{ clientY: 150 }] });
  assert.equal(content.dataset.pulling, 'true');
  listeners.touchcancel({});
  assert.equal(content.dataset.pulling, 'false');
});

test('dialog drag coalesces touchmove events into one animation frame', () => {
  const listeners = {};
  let rafCb = null;
  let rafCount = 0;
  const dialog = {
    style: {},
    addEventListener: (t, fn) => { listeners[t] = fn; },
    querySelector: () => ({ scrollTop: 0 })
  };
  const doc = {
    defaultView: {
      requestAnimationFrame: (fn) => {
        rafCount += 1;
        rafCb = fn;
        return 1;
      },
      cancelAnimationFrame: () => {}
    },
    querySelector: () => dialog
  };
  bindDialogBackdropAndSwipe(doc);
  listeners.touchstart({
    touches: [{ clientX: 100, clientY: 100 }],
    target: { closest: (s) => (s === '.dialog-head' ? {} : null) }
  });
  listeners.touchmove({ touches: [{ clientX: 100, clientY: 130 }] });
  listeners.touchmove({ touches: [{ clientX: 100, clientY: 150 }] });
  assert.equal(rafCount, 1);
  rafCb();
  assert.equal(dialog.style.transform, 'translateY(50px)');
});

test('agenda minute tick updates countdown in place until boundary', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 9, 12, 0)
  });
  const nowMs = new Date(2026, 11, 9, 12, 0).getTime();
  const state = {
    ...store.getState(),
    todayEvents: [{
      event_id: 'e1',
      instance_date: '2026-12-09',
      start_hhmm: '12:30',
      end_hhmm: '14:00',
      title: '面试准备'
    }]
  };
  const kicker = { innerHTML: '' };
  const ui = {
    store: { getState: () => state },
    lastAgendaSig: buildAgendaTimeSignature(state, nowMs),
    doc: {
      querySelector: (s) => (s === '#content' ? {
        querySelector: (q) => {
          if (q === '.hero[data-item-key]') {
            return {
              getAttribute: () => 'event:e1@2026-12-09',
              querySelector: (inner) => (inner === '.t-minus' ? kicker : null)
            };
          }
          return null;
        }
      } : null)
    }
  };
  assert.equal(syncAgendaMinuteDom(ui, nowMs + 60_000), true);
  assert.match(kicker.innerHTML, /29 分钟/);
  assert.equal(syncAgendaMinuteDom(ui, nowMs + 31 * 60_000), false);
  store.destroy();
});

test('recurring todo bucketing matches daily oracle without Date churn', () => {
  const todos = [
    { todo_id: 'd', assignee: '@me', schedule_kind: 'daily', enabled: true },
    { todo_id: 'w', assignee: '@me', schedule_kind: 'weekdays', enabled: true },
    {
      todo_id: 'wk', assignee: '@me', schedule_kind: 'weekly',
      weekly_dow: 3, enabled: true
    }
  ];
  const buckets = bucketTodosByDate(todos, '2026-12-01', '2026-12-31');
  for (let i = 0; i < 31; i += 1) {
    const iso = addDaysIso('2026-12-01', i);
    const expected = todos.filter((t) => todoAppliesOnDate(t, iso)).length;
    assert.equal((buckets.get(iso) || []).length, expected, iso);
  }
});
