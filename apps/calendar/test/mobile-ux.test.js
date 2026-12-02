import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  cleanInlineTokens,
  isTodoActive,
  isTodoRetreated,
  parseInlineSchedule
} from '../src/domain/todo-model.js';
import { createAppStore } from '../src/state/app-store.js';
import {
  buildWeekCells,
  renderAgendaView,
  renderMonthView
} from '../src/ui/agenda-month-view.js';
import {
  buildEventDialogHtml,
  buildTodoDialogHtml
} from '../src/ui/dialogs.js';
import {
  handleDialogClick,
  syncEventEndOnStartEdit,
  updateFormDialogDom
} from '../src/ui/dialog-handlers.js';
import { handleComposerFocus } from '../src/ui/composer-handlers.js';
import {
  stepCalendarRange,
  toggleSecretInput
} from '../src/ui/dom-handlers.js';
import { handleAppBack } from '../src/ui/mobile-ux.js';
import { handlePickerClick } from '../src/ui/pickers.js';
import { renderSettingsView } from '../src/ui/settings-view.js';
import { renderTodoView } from '../src/ui/todo-view.js';
import {
  buildAsciiUnderlayHtml,
  buildMoreMenuHtml,
  buildTopbarMeta
} from '../src/ui/underlay.js';

test('parses inline schedule keywords and cleans quick composer text', () => {
  assert.deepEqual(
    parseInlineSchedule('晨跑 @me 每天 07:00'),
    { schedule: '每天', weeklyDow: null }
  );
  assert.deepEqual(
    parseInlineSchedule('汇总周报 @work-agent 每周五 17:30'),
    { schedule: '每周', weeklyDow: 5 }
  );
  assert.deepEqual(
    parseInlineSchedule('周日复盘 @me 每周日 20:00'),
    { schedule: '每周', weeklyDow: 0 }
  );
  assert.equal(
    cleanInlineTokens('汇总周报 @work-agent 每周五 17:30', ['@work-agent']),
    '汇总周报'
  );
});

test('uses single-row topbar with page context and no tty bar', () => {
  const indexHtml = readFileSync(
    new URL('../index.html', import.meta.url), 'utf8'
  );
  assert.equal(indexHtml.includes('tty-bar'), false);
  assert.ok(indexHtml.includes('id="page-sub"'));
  assert.ok(indexHtml.includes('id="more-button"'));
  assert.ok(indexHtml.includes('id="more-menu"'));

  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const base = store.getState();
  assert.deepEqual(buildTopbarMeta(base), {
    title: '今日',
    sub: '11月24日 周二',
    showCreate: true,
    showMore: true,
    statusText: '',
    statusDot: ''
  });

  store.setViewState({ page: 'month', viewYear: 2026, viewMonth: 9 });
  const monthMeta = buildTopbarMeta(store.getState());
  assert.equal(monthMeta.title, '月历');
  assert.equal(monthMeta.sub, '2026年10月');
  assert.equal(monthMeta.showCreate, true);

  store.setViewState({ page: 'todo' });
  const todoMeta = buildTopbarMeta(store.getState());
  assert.equal(todoMeta.title, '待办');
  assert.equal(todoMeta.showCreate, false);
  assert.equal(todoMeta.showMore, true);
  assert.match(todoMeta.sub, /项进行中$/);

  store.setViewState({ page: 'settings' });
  const settingsMeta = buildTopbarMeta(store.getState());
  assert.equal(settingsMeta.showCreate, false);
  assert.equal(settingsMeta.showMore, false);

  const queued = buildTopbarMeta({
    ...base,
    mode: 'cloud',
    connectionStatus: 'suspended',
    offlineQueue: { mutations: [{}], receipts: [{}] }
  });
  assert.ok(queued.statusText.includes('queue 2'));
  store.destroy();
});

test('renders page-aware more menu and closes it on back', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const monthMenu = buildMoreMenuHtml(
    { ...store.getState(), page: 'month', theme: 'white' }, {}
  );
  assert.ok(monthMenu.includes('data-open-settings'));
  assert.ok(monthMenu.includes('data-set-theme="black"'));
  assert.ok(monthMenu.includes('data-toggle-month-mode'));

  const menu = { hidden: false };
  const ui = {
    doc: {
      querySelector: (sel) => (sel === '#more-menu' ? menu : null)
    },
    store,
    menuOpen: true
  };
  const navCalls = [];
  assert.equal(handleAppBack(ui, (p) => navCalls.push(p)), true);
  assert.equal(ui.menuOpen, false);
  assert.equal(menu.hidden, true);
  assert.deepEqual(navCalls, []);
  store.destroy();
});

test('navigates Android/mobile back stack from dialog -> settings -> agenda',
  () => {
    const store = createAppStore({
      clock: () => new Date(2026, 10, 24, 9, 0, 0)
    });
    let dialogOpen = true;
    const dialog = {
      get open() {
        return dialogOpen;
      },
      close: () => {
        dialogOpen = false;
      },
      removeAttribute: () => {}
    };
    const ui = {
      doc: { querySelector: (sel) => (sel === '#form-dialog' ? dialog : null) },
      store
    };
    const navCalls = [];
    const onNavigate = (page) => {
      navCalls.push(page);
      store.setViewState({ page });
    };

    store.setViewState({ page: 'month' });
    store.setViewState({ page: 'settings' });
    assert.equal(handleAppBack(ui, onNavigate), true);
    assert.equal(dialogOpen, false);
    assert.deepEqual(navCalls, []);

    assert.equal(handleAppBack(ui, onNavigate), true);
    assert.equal(store.getState().page, 'month');

    assert.equal(handleAppBack(ui, onNavigate), true);
    assert.equal(store.getState().page, 'agenda');

    assert.equal(handleAppBack(ui, onNavigate), false);
    store.destroy();
  });

test('auto-advances end time on start edit and toggles secret inputs', () => {
  const startEl = { value: '14:30' };
  const endEl = { value: '11:00' };
  const form = {
    querySelector: (sel) => {
      if (sel === '#ev-start') {
        return startEl;
      }
      return sel === '#ev-end' ? endEl : null;
    }
  };
  syncEventEndOnStartEdit(form, { target: { id: 'ev-start' } });
  assert.equal(endEl.value, '15:30');

  const secretInput = { type: 'password' };
  const toggleBtn = { dataset: { toggleSecret: 'ag-key' }, textContent: '显示' };
  const box = {
    querySelector: (sel) => (sel === '#ag-key' ? secretInput : null)
  };
  toggleSecretInput(box, toggleBtn);
  assert.equal(secretInput.type, 'text');
  assert.equal(toggleBtn.textContent, '隐藏');
  toggleSecretInput(box, toggleBtn);
  assert.equal(secretInput.type, 'password');
  assert.equal(toggleBtn.textContent, '显示');
});

test('renders minimal hero progress and retreats past events quietly', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const base = store.getState();
  const liveAgenda = renderAgendaView(
    base, Date.parse('2026-11-24T14:45:00')
  );
  assert.ok(liveAgenda.includes('正在进行'));
  assert.ok(liveAgenda.includes('progress-track'));
  assert.equal(liveAgenda.includes('通知 -10m'), false);
  assert.ok(liveAgenda.includes('row ultra past'));
  assert.equal(liveAgenda.includes('强提醒响铃'), false);
  store.destroy();
});

test('labels tomorrow preview rows and drops dangling underlay ruler', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const base = store.getState();
  const html = renderAgendaView(base, Date.parse('2026-11-24T09:00:00'));
  assert.ok(html.includes('明天 · 2026-11-25'));
  assert.match(html, /row-time[^>]*>明天<small>10:30<\/small>/);

  const underlayHtml = buildAsciiUnderlayHtml(base);
  assert.equal(underlayHtml.includes('01│'), false);
  assert.equal(underlayHtml.includes('04│'), false);
  assert.ok(underlayHtml.includes('00h'));
  store.destroy();
});

test('defaults month view to a 7-day week strip with full-month toggle', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 30, 9, 0, 0)
  });
  const base = store.getState();
  const week = buildWeekCells('2026-11-30');
  assert.equal(week.length, 7);
  assert.equal(week[0].iso, '2026-11-30');
  assert.equal(week[6].iso, '2026-12-06');

  const monthHtml = renderMonthView(base);
  assert.equal((monthHtml.match(/data-pick-date=/g) || []).length, 7);
  assert.ok(monthHtml.includes('data-toggle-month-mode'));
  assert.equal(monthHtml.includes('+ 添加'), false);

  const fullHtml = renderMonthView(base, true);
  assert.equal((fullHtml.match(/data-pick-date=/g) || []).length, 42);

  const ui = {
    store,
    prefs: { monthExpanded: false },
    render: () => {}
  };
  stepCalendarRange(ui, 1, false);
  assert.equal(store.getState().selectedDate, '2026-12-07');
  store.destroy();
});

test('renders single-line todo composer and quiet unboxed todo rows', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const base = store.getState();
  const collapsed = renderTodoView(base, { expanded: false, text: '' });
  assert.equal(collapsed.includes('composer-bar'), false);
  assert.equal(collapsed.includes('QUEUED'), false);
  assert.equal(collapsed.includes('cron '), false);
  assert.equal(collapsed.includes('LOCKED · 本机锁'), false);
  assert.equal(collapsed.includes('todo-group'), false);
  assert.ok(collapsed.includes('唤醒 · 2'));
  assert.ok(collapsed.includes('待办 · 1'));
  assert.ok(collapsed.includes('switch-thin'));

  let rendered = false;
  const composer = { expanded: false, text: '', target: '@me', time: '07:30' };
  const ui = { composer, render: () => { rendered = true; } };
  handleComposerFocus(ui);
  assert.equal(composer.expanded, true);
  assert.equal(rendered, true);

  const expanded = renderTodoView(base, composer);
  assert.ok(expanded.includes('composer-bar'));
  assert.ok(expanded.includes('data-agent-route'));
  assert.equal(expanded.includes('chip-strip'), false);
  store.destroy();
});

test('renders empty states, past-event retreat, and offline queue badges',
  () => {
    const store = createAppStore({
      clock: () => new Date(2026, 10, 24, 22, 30, 0)
    });
    const base = store.getState();
    const lateAgenda = renderAgendaView(
      base, Date.parse('2026-11-24T23:30:00')
    );
    assert.ok(lateAgenda.includes('今日已结束 · 末场回顾'));
    assert.ok(lateAgenda.includes('row ultra past'));

    const monthHtml = renderMonthView(base);
    assert.ok(monthHtml.includes('aria-label="2026-11-24'));

    const emptyTodoHtml = renderTodoView({ ...base, todos: [] });
    assert.ok(emptyTodoHtml.includes('暂无待办或唤醒任务'));

    const queuedState = {
      ...base,
      mode: 'cloud',
      connectionStatus: 'suspended',
      baseUrl: 'https://pocket.example.com',
      namespace: 'default',
      identity: { kind: 'device', label: 'Phone', scopes: ['*'] },
      agentGrants: [],
      offlineQueue: { mutations: [{}], receipts: [{}] }
    };
    const tty = buildTopbarMeta(queuedState);
    assert.ok(tty.statusText.includes('IDLE · SAVING · queue 2'));
    const settingsHtml = renderSettingsView(queuedState);
    assert.ok(settingsHtml.includes('待同步队列 2 项'));
    assert.ok(settingsHtml.includes('ns/default'));
    assert.ok(settingsHtml.includes('断开切回本地'));
    assert.ok(settingsHtml.includes('尚未绑定外部 Agent'));
    store.destroy();
  });

test('normalizes uppercase mobile @Agent handles and applies duration chips',
  async () => {
    const store = createAppStore({
      clock: () => new Date(2026, 10, 24, 9, 0, 0)
    });
    const saved = await store.saveAgent({
      agentId: '  @Work-Mobile-Bot  ',
      name: 'Mobile Bot',
      endpointUrl: 'https://bot.example.com',
      credential: 'sec_1'
    });
    assert.equal(saved.agent_id, '@work-mobile-bot');

    const startEl = { value: '13:15' };
    const endEl = { value: '14:15' };
    const previewEl = { innerHTML: '' };
    const form = {
      dataset: { kind: 'event' },
      querySelector: (sel) => {
        if (sel === '#ev-start') {
          return startEl;
        }
        if (sel === '#ev-end') {
          return endEl;
        }
        if (sel === '#cli-preview') {
          return previewEl;
        }
        return null;
      }
    };
    const ui = {
      doc: {
        querySelector: (sel) => (sel === '#active-form' ? form : { close() {} })
      },
      store,
      editingId: null
    };
    const durBtn = { dataset: { durMins: '120' } };
    handleDialogClick(ui, {
      target: { closest: (s) => (s === '[data-dur-mins]' ? durBtn : null) }
    });
    assert.equal(endEl.value, '15:15');
    assert.ok(previewEl.innerHTML.includes('13:15..15:15'));

    endEl.value = '12:00';
    updateFormDialogDom(form, '2026-11-24');
    assert.ok(previewEl.innerHTML.includes('13:15..13:45 (自动顺延 +30m)'));
    store.destroy();
  });

function selectorZIndex(css, className) {
  let zIndex = 0;
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = clean.matchAll(/([^{}]+)\{([^{}]*)\}/g);
  for (const [, selectors, body] of blocks) {
    const names = selectors.split(',').map((s) => s.trim());
    if (!names.includes(className)) {
      continue;
    }
    const z = body.match(/z-index:\s*(\d+)/);
    if (z) {
      zIndex = Number(z[1]);
    }
  }
  return zIndex;
}

test('stacks topbar above content so more menu is not covered', () => {
  const css = readFileSync(
    new URL('../../../packages/design-system/terminal.css', import.meta.url),
    'utf8'
  );
  const topbarZ = selectorZIndex(css, '.topbar');
  const contentZ = selectorZIndex(css, '.content');
  const layerZ = selectorZIndex(css, '.quick-card-layer');
  assert.ok(
    topbarZ > contentZ,
    `topbar z-index (${topbarZ}) must exceed content (${contentZ})`
  );
  assert.ok(
    layerZ > topbarZ,
    `quick card layer (${layerZ}) must stay above topbar (${topbarZ})`
  );
});

function makePickerMockRoot(timeInput, labelEl, slotEl) {
  return {
    querySelector: (sel) => {
      if (sel === '#ev-start') {
        return timeInput;
      }
      if (sel === '[data-picker-label="ev-start"]') {
        return labelEl;
      }
      return sel === '[data-picker-slot="ev-start"]' ? slotEl : null;
    },
    querySelectorAll: () => []
  };
}

test('uses custom paper time/date pickers with no native OS pickers', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 27, 13, 15, 0)
  });
  const st = store.getState();
  const views = [
    buildEventDialogHtml(st, null),
    buildTodoDialogHtml(st, null),
    renderTodoView(st)
  ];
  for (const html of views) {
    assert.equal(html.includes('type="time"'), false);
    assert.equal(html.includes('type="date"'), false);
    assert.equal(html.includes('<select'), false);
  }
  const timeInput = { value: '13:10' };
  const labelEl = { textContent: '13:10' };
  const root = makePickerMockRoot(timeInput, labelEl, {
    hidden: false,
    innerHTML: ''
  });
  const changes = [];
  const stepBtn = { dataset: { pickMinStep: '1', pickerTarget: 'ev-start' } };
  const fakeEvent = {
    target: { closest: (s) => (s === '[data-pick-min-step]' ? stepBtn : null) }
  };
  const handled = handlePickerClick(
    root, fakeEvent, '2026-11-27', (tid, val) => changes.push([tid, val])
  );
  assert.equal(handled, true);
  assert.equal(timeInput.value, '13:11');
  assert.equal(labelEl.textContent, '13:11');
  assert.deepEqual(changes, [['ev-start', '13:11']]);
  assert.ok(
    views[0].includes('</div>\n      <div class="picker-slot"'),
    'time picker slots must sit full-width below range row'
  );
  store.destroy();
});

test('counts unique active todos and labels retreated count', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  await store.saveTodo({
    text: '单次唤醒',
    assignee: '@me',
    schedule: '明天',
    time_hhmm: '07:30'
  });
  const st = store.getState();
  const active = st.todos.filter((t) => isTodoActive(t)).length;
  const retreated = st.todos.filter((t) => isTodoRetreated(t)).length;
  const meta = buildTopbarMeta({ ...st, page: 'todo' });
  assert.equal(meta.sub, `${active} 项进行中`);

  const menuHtml = buildMoreMenuHtml({ ...st, page: 'todo' }, {});
  assert.ok(menuHtml.includes(`已完成或暂停 (${retreated})`));
  clearTimeout(store.toastTimer);
  store.destroy();
});

test('closes native dialog before lower overlays on system back', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  let dialogOpen = true;
  const dialog = {
    get open() { return dialogOpen; },
    close: () => { dialogOpen = false; },
    removeAttribute: () => { dialogOpen = false; }
  };
  const ui = {
    store,
    doc: {
      querySelector: (sel) => (sel === '#form-dialog' ? dialog : null)
    },
    menuOpen: true,
    expandedItemKey: 'event:demo_ev_1',
    render: () => {}
  };
  assert.equal(handleAppBack(ui, () => {}), true);
  assert.equal(dialogOpen, false);
  assert.equal(ui.menuOpen, true, 'lower menu untouched on first back');
  store.destroy();
});

test('expands only one occurrence of a recurring event across days', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 1, 4, 0, 0)
  });
  const st = store.getState();
  const todayKey = 'event:demo_ev_1@2026-12-01';
  const tomorrowKey = 'event:demo_ev_1@2026-12-02';
  const countPanels = (key) => (
    renderAgendaView(st, undefined, key, {})
      .match(/class="inline-detail"/g) || []
  ).length;
  assert.equal(countPanels(todayKey), 1);
  assert.equal(countPanels(tomorrowKey), 1);
  const tomorrowHtml = renderAgendaView(st, undefined, tomorrowKey, {});
  const heroPart = tomorrowHtml.split('今日 ·')[0];
  assert.equal(heroPart.includes('class="inline-detail"'), false);
  store.destroy();
});

function relLuminance(hex) {
  const rgb = hex.replace('#', '').match(/../g)
    .map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(fg, bg) {
  const a = relLuminance(fg);
  const b = relLuminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('keeps dark muted text readable and mutes retreated state dots', () => {
  const css = readFileSync(
    new URL('../../../packages/design-system/terminal.css', import.meta.url),
    'utf8'
  );
  const darkBlock = css.match(/body\[data-theme="black"\]\s*\{([^}]*)\}/)[1];
  const ink3 = darkBlock.match(/--ink-3:\s*(#[0-9a-f]{6})/i)[1];
  assert.ok(contrastRatio(ink3, '#171614') >= 4.5, 'paper contrast >= 4.5');
  assert.ok(contrastRatio(ink3, '#211f1c') >= 4.5, 'card contrast >= 4.5');

  assert.match(css, /\.row\.ultra\.past \.state-dot/);
  assert.match(css, /\.todo-row\.past \.state-dot/);
  assert.match(css, /\.quick-card-scrim\s*\{[^}]*inset-block-end:/);
  assert.match(css, /\.mini-stepper-row\s*\{[^}]*flex-wrap:\s*nowrap/);
});
