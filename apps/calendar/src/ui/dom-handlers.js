import { addDaysIso, dateViewPatch } from '../domain/date-time.js';
import {
  handleComposerInput,
  handleContentSubmit,
  syncComposerWhenSummaryText
} from './composer-handlers.js';
import { handleExtraContentClick } from './extra-handlers.js';
import { handleItemDetailClick, toggleItemExpansion } from './item-detail.js';
import {
  runSafely,
  showToast,
  showUndoToast,
  toggleSecretInput
} from './mobile-ux.js';
import { handlePickerClick } from './pickers.js';

export { handleComposerInput, handleContentSubmit };
export { runSafely, showToast, showUndoToast, toggleSecretInput };

function toggleAgentGrant(ui, btn, agentId, field) {
  const cur = ui.store.getState().agentGrants
    .find((a) => a.agent_id === agentId);
  if (cur) {
    const call = ui.store.setAgentScopeGrant(agentId, { [field]: !cur[field] });
    runSafely(ui, call, 'Agent 权限已更新', { trigger: btn });
  }
}

function copyTokenToClipboard(ui, secret) {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    showToast(ui, '当前环境不支持自动复制，请长按或全选复制');
    return;
  }
  navigator.clipboard.writeText(secret)
    .then(() => showToast(ui, '已复制到剪贴板'))
    .catch(() => showToast(ui, '复制被拦截，请手动全选复制'));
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
  ['[data-toggle-month-mode]', (ui) => {
    ui.prefs.monthExpanded = !ui.prefs.monthExpanded;
    ui.render();
  }],
  ['[data-toggle-done]', (ui) => {
    ui.prefs.showDone = !ui.prefs.showDone;
    ui.render();
  }],
  ['[data-toggle-composer-when]', (ui) => {
    ui.composer.whenOpen = !ui.composer.whenOpen;
    ui.render();
  }],
  ['[data-perm-test-ring]', (ui, btn) => runSafely(
    ui, ui.store.triggerTestAlarm(), '已触发测试响铃', { trigger: btn }
  )],
  ['[data-perm-refresh]', (ui, btn) => runSafely(
    ui, ui.store.refreshNativePermissions(), '已完成权限自检', { trigger: btn }
  )],
  ['[data-perm-jump]', (ui, btn) => runSafely(
    ui, ui.store.openNativePermission(btn.dataset.permJump), '',
    { trigger: btn }
  )],
  ['[data-grant-read]', (ui, btn) => toggleAgentGrant(
    ui, btn, btn.dataset.grantRead, 'canRead'
  )],
  ['[data-grant-write]', (ui, btn) => toggleAgentGrant(
    ui, btn, btn.dataset.grantWrite, 'canWrite'
  )],
  ['[data-toggle-secret]', (ui, btn) => toggleSecretInput(
    ui.doc.querySelector('#content'), btn
  )],
  ['[data-revoke-token]', (ui, btn) => runSafely(
    ui, ui.store.revokeToken(btn.dataset.revokeToken), '令牌已吊销',
    { trigger: btn }
  )],
  ['[data-mint-web-token]', (ui, btn) => runSafely(
    ui,
    ui.store.createScopedToken({ kind: 'web', label: 'Browser Web' }),
    '已签发 Web 令牌',
    { trigger: btn }
  )],
  ['[data-copy-token]', (ui, btn) => copyTokenToClipboard(
    ui, btn.dataset.copyToken
  )],
  ['[data-dismiss-token]', (ui) => ui.store.clearMintedToken()],
  ['[data-auth-tab]', (ui, btn) => {
    ui.prefs.authTab = btn.dataset.authTab;
    ui.render();
  }],
  ['[data-create-pair]', (ui, btn) => runSafely(
    ui, ui.store.createPairingCode(), '已生成 6 位配对码', { trigger: btn }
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

export function handleContentClick(ui, event) {
  const content = ui.doc.querySelector('#content');
  const todayIso = ui.store.getState().todayIso;
  const picked = handlePickerClick(content, event, todayIso, (tid, val) => {
    if (tid === 'quick-time') {
      ui.composer.time = val;
      syncComposerWhenSummaryText(content, ui.composer);
    } else if (tid === 'quick-date') {
      ui.composer.date = val;
      syncComposerWhenSummaryText(content, ui.composer);
    } else if (tid === 'inline-alarm-date' && ui.inlineEdit?.draft) {
      ui.inlineEdit.draft.once_date = val;
      ui.render();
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
