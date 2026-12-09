import { addDaysIso, dateViewPatch } from '../domain/date-time.js';
import { isTodoActive } from '../domain/todo-model.js';
import {
  handleComposerInput,
  handleContentSubmit,
  syncComposerWhenSummaryText
} from './composer-handlers.js';
import { handleExtraContentClick, saveUiPrefs } from './extra-handlers.js';
import { INLINE_TIME_ID } from './inline-editors.js';
import { applyInlineWheelValue } from './inline-time-editor.js';
import {
  handleItemDetailClick,
  toggleItemExpansion
} from './item-detail.js';
import {
  requestActionConfirm,
  resolveActionConfirm,
  runSafely,
  showToast,
  showUndoToast,
  toggleSecretInput
} from './mobile-ux.js';
import { handlePickerClick } from './pickers.js';
import { handlePowerClick } from './power-actions.js';
import { SETTINGS_CLICK_HANDLERS } from './settings-actions.js';
import {
  describeTodoToggleFeedback,
  shouldOfferPauseUndo
} from './todo-feedback.js';

export { handleComposerInput, handleContentSubmit };
export { runSafely, showToast, showUndoToast, toggleSecretInput };

function refreshComposerFutureSlot(ui) {
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:` +
    String(now.getMinutes()).padStart(2, '0');
  if (ui.composer.schedule === '今天' && ui.composer.time <= hhmm) {
    ui.composer.schedule = '明天';
    ui.composer.date = addDaysIso(ui.store.getState().todayIso, 1);
    if (ui.composer.time <= hhmm) {
      ui.composer.time = '07:30';
    }
  }
}

export function stepMonthView(ui, delta) {
  const st = ui.store.getState();
  const dt = new Date(st.viewYear, st.viewMonth + delta, 1);
  const call = ui.store.refreshMonthRange(dt.getFullYear(), dt.getMonth());
  runSafely(ui, call, '');
}

export function selectCalendarDate(ui, iso) {
  const st = ui.store.getState();
  const next = dateViewPatch(iso);
  if (next.viewYear !== st.viewYear || next.viewMonth !== st.viewMonth) {
    const call = ui.store.refreshMonthRange(next.viewYear, next.viewMonth, iso);
    runSafely(ui, call, '');
    return;
  }
  ui.store.setViewState({ focusDate: iso });
}

export function stepCalendarRange(ui, delta, expanded) {
  if (expanded) {
    stepMonthView(ui, delta);
    return;
  }
  const nextIso = addDaysIso(ui.store.getState().selectedDate, delta * 7);
  selectCalendarDate(ui, nextIso);
}

function handleCopySummary(ui, btn) {
  const key = ui.expandedItemKey || '';
  const id = key.startsWith('todo:') ? key.slice(5) : '';
  const td = (ui.store.getState().todos || []).find((t) => t.todo_id === id);
  const win = ui.doc?.defaultView;
  const clip = win?.navigator?.clipboard;
  if (!td?.result_summary || !clip?.writeText) {
    showToast(ui, '暂无可复制的摘要或剪贴板不可用', { kind: 'error' });
    return;
  }
  runSafely(ui, clip.writeText(td.result_summary), '摘要已复制', {
    trigger: btn
  });
}

function handleOpenRelease(ui) {
  const st = ui.store.getState();
  const path = st.appUpdate?.download_path || '/v1/app/releases/latest';
  const url = `${st.baseUrl || ''}${path}`;
  const win = ui.doc?.defaultView;
  if (win?.open) {
    win.open(url, '_blank', 'noopener');
  } else {
    showToast(ui, `请前往 ${url} 下载`);
  }
}

function handleResetDemo(ui) {
  const st = ui.store.getState();
  const demos = [
    ...st.masterEvents.filter((e) => String(e.event_id).startsWith('demo_')),
    ...st.todos.filter((t) => String(t.todo_id).startsWith('demo_'))
  ];
  requestActionConfirm(ui, {
    key: 'reset-demo',
    title: '清空演示数据',
    text: `将移除 ${demos.length} 条内置演示日程与待办，开始你的空白日程。`,
    run: () => runSafely(
      ui,
      Promise.all(demos.map((d) => (
        d.event_id
          ? ui.store.removeEvent(d.event_id)
          : ui.store.removeTodo(d.todo_id)
      ))),
      '演示数据已清空'
    )
  });
}

function handleTodoToggleWithFeedback(ui, btn) {
  const id = btn.dataset.toggleTodo || btn.dataset.switchTodo;
  const todo = ui.store.getState().todos.find((t) => t.todo_id === id);
  if (!todo) {
    return;
  }
  if (btn.dataset.switchTodo && shouldOfferPauseUndo(todo)) {
    runSafely(ui, ui.store.toggleTodo(id), '', {
      trigger: btn,
      onOk: () => showUndoToast(ui, '已暂停周期响铃', () => (
        ui.store.saveTodo({ todo_id: id, enabled: true })
      ))
    });
    return;
  }
  const msg = btn.dataset.toggleTodo
    ? describeTodoToggleFeedback(todo, !todo.done)
    : '';
  runSafely(ui, ui.store.toggleTodo(id), msg, { trigger: btn });
}

const CLICK_HANDLERS = [
  ['[data-clear-composer]', (ui) => {
    ui.composer.text = '';
    ui.render();
  }],
  ['[data-copy-summary]', handleCopySummary],
  ['[data-open-release]', handleOpenRelease],
  ['[data-reset-demo]', handleResetDemo],
  ...SETTINGS_CLICK_HANDLERS,
  ['[data-toggle-month-mode]', (ui) => {
    ui.prefs.monthExpanded = !ui.prefs.monthExpanded;
    saveUiPrefs(ui.storage, ui.prefs);
    ui.render();
  }],
  ['[data-toggle-done]', (ui) => {
    ui.prefs.showDone = !ui.prefs.showDone;
    saveUiPrefs(ui.storage, ui.prefs);
    ui.render();
  }],
  ['[data-goto-date]', (ui, btn) => {
    const iso = btn.dataset.gotoDate;
    ui.navigate?.('month');
    selectCalendarDate(ui, iso);
  }],
  ['[data-agenda-shift]', (ui, btn) => {
    const val = btn.dataset.agendaShift;
    ui.shiftAgendaDay?.(val === 'reset' ? 0 : Number(val));
  }],
  ['[data-action-confirm-ok]', (ui) => resolveActionConfirm(ui, true)],
  ['[data-action-confirm-cancel]', (ui) => resolveActionConfirm(ui, false)],
  ['[data-clear-done]', (ui) => {
    const done = ui.store.getState().todos.filter((t) => !isTodoActive(t));
    if (done.length === 0) {
      return;
    }
    requestActionConfirm(ui, {
      key: 'clear-done',
      title: '清空已完成与暂停',
      text: `将移除 ${done.length} 项已完成或暂停的事项，可在 4.5 秒内撤销。`,
      run: () => runSafely(
        ui,
        Promise.all(done.map((t) => ui.store.removeTodo(t.todo_id))),
        '',
        {
          onOk: () => showUndoToast(
            ui,
            `已清空 ${done.length} 项`,
            () => Promise.all(done.map((t) => {
              const snap = { ...t, restore: true };
              delete snap.base_revision;
              delete snap.revision;
              return ui.store.saveTodo(snap);
            }))
          )
        }
      )
    });
  }],
  ['[data-toggle-composer-when]', (ui) => {
    ui.composer.whenOpen = !ui.composer.whenOpen;
    ui.render();
  }],
  ['[data-toggle-item]', (ui, btn) => toggleItemExpansion(
    ui, btn.dataset.toggleItem, btn.dataset.itemId
  )],
  ['[data-edit]', (ui, btn) => ui.openModal('event', btn.dataset.edit)],
  ['[data-open-event]', (ui) => ui.openModal('event', null)],
  ['[data-pick-date]', (ui, btn) => selectCalendarDate(
    ui, btn.dataset.pickDate
  )],
  ['[data-month-step]', (ui, btn) => stepMonthView(
    ui, Number(btn.dataset.monthStep)
  )],
  ['[data-week-step]', (ui, btn) => stepCalendarRange(
    ui, Number(btn.dataset.weekStep), false
  )],
  ['[data-month-today]', (ui) => selectCalendarDate(
    ui, ui.store.getState().todayIso
  )],
  ['[data-quick-target]', (ui, btn) => {
    const nextTarget = btn.dataset.quickTarget;
    if (ui.composer.target === 'none' && nextTarget !== 'none') {
      refreshComposerFutureSlot(ui);
    }
    ui.composer.target = nextTarget;
    ui.prefs.agentMenuOpen = false;
    ui.render();
  }],
  ['[data-agent-route]', (ui) => {
    const agents = ui.store.getState().agents || [];
    if (!agents.some((ag) => ag.active !== false)) {
      ui.prefs.agentMenuOpen = false;
      ui.openModal?.('agent', null);
      return;
    }
    ui.prefs.agentMenuOpen = !ui.prefs.agentMenuOpen;
    ui.render();
  }],
  ['[data-quick-schedule]', (ui, btn) => {
    ui.composer.schedule = btn.dataset.quickSchedule;
    ui.composer.timeTouched = true;
    ui.render();
  }],
  ['[data-quick-dow]', (ui, btn) => {
    ui.composer.weeklyDow = Number(btn.dataset.quickDow);
    ui.render();
  }],
  ['[data-sort-todos]', (ui, btn) => {
    ui.prefs.todoSort = btn.dataset.sortTodos;
    saveUiPrefs(ui.storage, ui.prefs);
    ui.render();
  }],
  ['[data-set-week-start]', (ui, btn) => {
    ui.prefs.weekStart = btn.dataset.setWeekStart === 'sun' ? 'sun' : 'mon';
    saveUiPrefs(ui.storage, ui.prefs);
    ui.render();
  }],
  ['[data-toggle-todo], [data-switch-todo]', (ui, btn) => {
    handleTodoToggleWithFeedback(ui, btn);
  }],
  ['[data-trigger-todo]', (ui, btn) => runSafely(
    ui,
    ui.store.triggerAgentTodo(btn.dataset.triggerTodo),
    '已触发投递',
    { trigger: btn }
  )],
  ['[data-edit-todo]', (ui, btn) => ui.openModal('todo', btn.dataset.editTodo)]
];

function runPowerAction(ui, task) {
  runSafely(ui, task, '', {
    onOk: (msg) => {
      if (msg) {
        showToast(ui, msg);
      }
      ui.render();
    }
  });
}

export function handleContentClick(ui, event) {
  const powerRes = handlePowerClick(ui, event);
  if (powerRes && typeof powerRes.then === 'function') {
    runPowerAction(ui, powerRes);
    return;
  }
  if (powerRes === true) {
    return;
  }
  const content = ui.doc.querySelector('#content');
  const todayIso = ui.store.getState().todayIso;
  const picked = handlePickerClick(content, event, todayIso, {
    onChange: (tid, val) => {
      if (tid === 'quick-time') {
        ui.composer.time = val;
        ui.composer.timeTouched = true;
        syncComposerWhenSummaryText(content, ui.composer);
      } else if (tid === 'quick-date') {
        ui.composer.date = val;
        syncComposerWhenSummaryText(content, ui.composer);
      } else if (tid === 'inline-alarm-date' && ui.inlineEdit?.draft) {
        ui.inlineEdit.draft.once_date = val;
        ui.render();
      } else if (tid === INLINE_TIME_ID) {
        applyInlineWheelValue(ui, val);
      }
    }
  });
  if (picked || handleExtraContentClick(ui, event) ||
      handleItemDetailClick(ui, event)) {
    return;
  }
  for (const [selector, handler] of CLICK_HANDLERS) {
    const btn = event.target.closest(selector);
    if (btn) {
      handler(ui, btn);
      return;
    }
  }
}
