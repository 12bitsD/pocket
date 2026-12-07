import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import { renderAgendaView } from '../src/ui/agenda-view.js';
import { submitComposerPaste } from '../src/ui/composer-handlers.js';
import { buildAlarmEditorHtml } from '../src/ui/inline-editors.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import { shouldAcceptMonthSwipe } from '../src/ui/mobile-ux.js';
import {
  closeQuickCardWithGuard,
  handleQuickCardClick,
  openQuickCard
} from '../src/ui/quick-card.js';
import { buildPermissionsCardHtml } from '../src/ui/settings-device.js';
import { buildFeishuDialogHtml } from '../src/ui/settings-sections.js';
import { buildMoreMenuHtml, buildTopbarMeta } from '../src/ui/underlay.js';

function baseState(patch = {}) {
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

function makeEvent(id, start, end, title) {
  return {
    event_id: id,
    instance_date: '2026-12-07',
    start_hhmm: start,
    end_hhmm: end,
    title,
    reminder_policy: 'none'
  };
}

test('all-ended day summarizes count instead of last-event recap', () => {
  const st = baseState({
    todayEvents: [
      makeEvent('e1', '08:00', '09:00', '早会'),
      { ...makeEvent('e2', '09:00', '10:00', '评审'), reminder_policy: 'alarm' }
    ]
  });
  const html = renderAgendaView(st, Date.parse('2026-12-07T18:00:00'), '', {});
  assert.ok(html.includes('今日日程已全部结束 · 共 2 项'));
  assert.equal(html.includes('08:00 – 09:00'), false, 'no stale hero');
});

test('today list marks gaps >= 90m and inserts current-time line', () => {
  const st = baseState({
    todayEvents: [
      makeEvent('g1', '08:00', '09:00', '早会'),
      makeEvent('g2', '11:00', '12:00', '午前会')
    ]
  });
  const html = renderAgendaView(st, Date.parse('2026-12-07T10:15:00'), '', {});
  assert.match(html, /空档 2h/);
  assert.match(html, /now-line[^>]*>.*10:15/);
});

test('month selected-day header shows exact total duration', () => {
  const st = baseState({
    page: 'month',
    selectedDate: '2026-12-07',
    monthEvents: [
      makeEvent('m1', '09:00', '10:15', 'A'),
      makeEvent('m2', '14:00', '15:00', 'B')
    ]
  });
  const html = renderMonthView(st, false, '', {});
  assert.ok(html.includes('2h 15m'), 'no toFixed rounding error');
});

test('edge swipes and wheel swipes are excluded from month nav', () => {
  const wheelTarget = {
    closest: (sel) => (sel.includes('.picker-wheel-col') ? {} : null)
  };
  const cellTarget = { closest: () => null };
  assert.equal(shouldAcceptMonthSwipe(8, 120, wheelTarget, 390), false);
  assert.equal(shouldAcceptMonthSwipe(378, 120, cellTarget, 390), false);
  assert.equal(shouldAcceptMonthSwipe(150, 120, wheelTarget, 390), false);
  assert.equal(shouldAcceptMonthSwipe(150, 120, cellTarget, 390), true);
});

test('composer multi-line paste creates separate todos', async () => {
  const saved = [];
  const ui = {
    store: {
      getState: () => baseState(),
      saveTodo: (d) => {
        saved.push(d.text);
        return Promise.resolve(d);
      }
    },
    composer: { target: 'none', text: '' },
    prefs: {},
    doc: { querySelector: () => null },
    render() {}
  };
  await submitComposerPaste(ui, '买牛奶\n回复邮件\n\n预约体检');
  assert.deepEqual(saved, ['买牛奶', '回复邮件', '预约体检']);
});

test('dirty quick card close asks confirmation before discarding', () => {
  const st = baseState();
  const ui = {
    store: { getState: () => st },
    doc: { querySelector: () => null },
    prefs: {},
    render() {},
    syncQuickCard() {}
  };
  openQuickCard(ui, 'event', null);
  ui.quickCard.draft.title = '未保存草稿';
  const closeBtn = { dataset: { qcAction: 'close' } };
  handleQuickCardClick(ui, {
    target: {
      closest: (sel) => (sel === '[data-qc-action]' ? closeBtn : null)
    }
  });
  assert.ok(ui.quickCard, 'card stays open');
  assert.equal(ui.pendingActionConfirm?.key, 'discard-quick-card');
  closeQuickCardWithGuard(ui, true);
  assert.equal(ui.quickCard, null);
});

test('inline alarm editor offers relative quick chips', () => {
  const html = buildAlarmEditorHtml(
    { schedule: '今天', once_date: '2026-12-07', time_hhmm: '09:20' },
    '2026-12-07'
  );
  assert.ok(html.includes('data-alarm-rel="15"'));
  assert.ok(html.includes('data-alarm-rel="30"'));
  assert.ok(html.includes('data-alarm-rel="60"'));
  assert.ok(html.includes('设为闹钟'));
});

test('detail shows source metadata and ready permissions collapse', () => {
  const st = baseState();
  const ev = {
    ...makeEvent('x1', '09:00', '10:00', '同步会议'),
    event_date: '2026-12-07',
    source: 'feishu',
    updated_at: '2026-12-07T08:30:00+08:00'
  };
  assert.match(buildItemDetailHtml('event', ev, st, {}), /来源 feishu/);

  const readyPerms = buildPermissionsCardHtml({
    exactAlarm: true,
    notifications: true,
    fullScreenIntent: true,
    batteryOptimization: true
  }, new Set());
  assert.ok(readyPerms.includes('全部就绪'));
  assert.equal(readyPerms.includes('open'), false);
});

test('feishu guide and reconnect attempt label render', () => {
  const dlg = buildFeishuDialogHtml(baseState({ integrations: [] }));
  assert.ok(dlg.includes('配置指引'));
  const meta = buildTopbarMeta(baseState({
    mode: 'cloud', connectionStatus: 'reconnecting', reconnectAttempt: 2
  }));
  assert.match(meta.statusText, /重连中 · 第 2 次/);
  const menu = buildMoreMenuHtml(baseState({ page: 'agenda' }), {});
  assert.ok(menu.includes('role="menuitem"'));
});
