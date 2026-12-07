import { addDaysIso, dateViewPatch } from '../domain/date-time.js';
import { isTodoActive } from '../domain/todo-model.js';
import {
  describeLiveUpdateResult,
  describePinWidgetResult
} from '../native/surface-bridge.js';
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
  runSafely,
  showToast,
  showUndoToast,
  toggleSecretInput
} from './mobile-ux.js';
import { handlePickerClick } from './pickers.js';
import { handlePowerClick } from './power-actions.js';
import { buildDiagnosticsText } from './settings-device.js';

export { handleComposerInput, handleContentSubmit };
export { runSafely, showToast, showUndoToast, toggleSecretInput };

function handleCopyDiagnostics(ui, btn) {
  const st = ui.store.getState();
  const ver = st.installedApp?.versionName || '0.2.8';
  const text = buildDiagnosticsText(st, ver);
  const nav = ui.doc?.defaultView?.navigator;
  const clip = nav?.clipboard;
  const call = clip?.writeText
    ? clip.writeText(text)
    : Promise.reject(new Error('当前环境不支持剪贴板'));
  runSafely(ui, call, '诊断信息已复制（已脱敏）', { trigger: btn });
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

function handleCheckAppUpdate(ui, btn) {
  runSafely(ui, ui.store.checkAppUpdate(), '', {
    trigger: btn,
    onOk: (res) => {
      const msg = res?.available
        ? `发现新版 v${res.release.version_name}`
        : '当前已是最新版本';
      showToast(ui, msg);
    }
  });
}

function handleInstallAppUpdate(ui, btn) {
  runSafely(ui, ui.store.installAppUpdate(), '', {
    trigger: btn,
    onOk: (res) => {
      const msg = res?.status === 'PERMISSION_REQUIRED'
        ? '请开启「允许安装未知应用」后再次点击更新'
        : '下载校验完成，正在调起系统安装器…';
      showToast(ui, msg);
    }
  });
}

const CLICK_HANDLERS = [
  ['[data-check-app-update]', handleCheckAppUpdate],
  ['[data-install-app-update]', handleInstallAppUpdate],
  ['[data-dismiss-app-update]', (ui) => ui.store.dismissAppUpdate()],
  ['[data-open-settings]', (ui) => ui.navigate?.('settings')],
  ['[data-set-theme]', (ui, btn) => ui.store.setTheme(btn.dataset.setTheme)],
  ['[data-toggle-motion]', (ui) => {
    ui.store.setViewState({ motionOff: !ui.store.getState().motionOff });
  }],
  ['[data-copy-diagnostics]', (ui, btn) => {
    handleCopyDiagnostics(ui, btn);
  }],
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
  ['[data-clear-done]', (ui) => {
    const done = ui.store.getState().todos.filter((t) => !isTodoActive(t));
    if (done.length === 0) {
      return;
    }
    runSafely(
      ui,
      Promise.all(done.map((t) => ui.store.removeTodo(t.todo_id))),
      '',
      {
        onOk: () => showUndoToast(
          ui,
          `已清空 ${done.length} 项`,
          () => Promise.all(done.map((t) => {
            const snap = { ...t };
            delete snap.todo_id;
            delete snap.base_revision;
            return ui.store.saveTodo(snap);
          }))
        )
      }
    );
  }],
  ['[data-toggle-composer-when]', (ui) => {
    ui.composer.whenOpen = !ui.composer.whenOpen;
    ui.render();
  }],
  ['[data-perm-test-ring]', (ui, btn) => runSafely(
    ui, ui.store.triggerTestAlarm(), '已触发测试响铃', { trigger: btn }
  )],
  ['[data-perm-test-fluid]', (ui, btn) => runSafely(
    ui, ui.store.toggleFluidPreview(), '', {
      trigger: btn,
      onOk: (res) => {
        if (res) {
          showToast(ui, describeLiveUpdateResult(res));
        }
      }
    }
  )],
  ['[data-pin-widget]', (ui, btn) => runSafely(
    ui, ui.store.requestPinWidget(), '', {
      trigger: btn,
      onOk: (res) => {
        if (res) {
          showToast(ui, describePinWidgetResult(res));
        }
      }
    }
  )],
  ['[data-perm-refresh]', (ui, btn) => runSafely(
    ui, ui.store.refreshNativePermissions(), '已完成权限自检', { trigger: btn }
  )],
  ['[data-perm-jump]', (ui, btn) => runSafely(
    ui, ui.store.openNativePermission(btn.dataset.permJump), '',
    { trigger: btn }
  )],
  ['[data-toggle-secret]', (ui, btn) => toggleSecretInput(
    ui.doc.querySelector('#content'), btn
  )],
  ['[data-disconnect-cloud]', (ui) => {
    ui.store.disconnectCloud();
    showToast(ui, '已切回本地演示模式');
  }],
  ['[data-open-agent]', (ui) => ui.openModal('agent', null)],
  ['[data-edit-agent]', (ui, btn) => ui.openModal(
    'agent', btn.dataset.editAgent
  )],
  ['[data-revoke-agent]', (ui, btn) => runSafely(
    ui, ui.store.revokeAgent(btn.dataset.revokeAgent), '已停用',
    { trigger: btn }
  )],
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
    ui.composer.target = btn.dataset.quickTarget;
    ui.prefs.agentMenuOpen = false;
    ui.render();
  }],
  ['[data-agent-route]', (ui) => {
    ui.prefs.agentMenuOpen = !ui.prefs.agentMenuOpen;
    ui.render();
  }],
  ['[data-quick-schedule]', (ui, btn) => {
    ui.composer.schedule = btn.dataset.quickSchedule;
    ui.render();
  }],
  ['[data-quick-dow]', (ui, btn) => {
    ui.composer.weeklyDow = Number(btn.dataset.quickDow);
    ui.render();
  }],
  ['[data-toggle-todo], [data-switch-todo]', (ui, btn) => {
    const id = btn.dataset.toggleTodo || btn.dataset.switchTodo;
    runSafely(ui, ui.store.toggleTodo(id), '', { trigger: btn });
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
