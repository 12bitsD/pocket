import { isTodoActive } from '../domain/todo-model.js';
import {
  describeLiveUpdateResult,
  describePinWidgetResult
} from '../native/surface-bridge.js';
import { saveUiPrefs } from './extra-handlers.js';
import {
  requestActionConfirm,
  runSafely,
  showToast,
  toggleSecretInput
} from './mobile-ux.js';
import { buildDiagnosticsText } from './settings-device.js';

function handleCopyDiagnostics(ui, btn) {
  const st = ui.store.getState();
  const ver = st.installedApp?.versionName || '0.3.1';
  const text = buildDiagnosticsText(st, ver);
  const nav = ui.doc?.defaultView?.navigator;
  const clip = nav?.clipboard;
  const call = clip?.writeText
    ? clip.writeText(text)
    : Promise.reject(new Error('当前环境不支持剪贴板'));
  runSafely(ui, call, '诊断信息已复制（已脱敏）', { trigger: btn });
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

function handleEnableAgent(ui, btn) {
  const ag = (ui.store.getState().agents || []).find(
    (a) => a.agent_id === btn.dataset.enableAgent
  );
  if (ag) {
    runSafely(ui, ui.store.saveAgent({
      agentId: ag.agent_id, name: ag.name, endpointUrl: ag.endpoint_url
    }), '已重新启用', { trigger: btn });
  }
}

function handleDisconnectCloud(ui) {
  const q = ui.store.getState().offlineQueue;
  const qLen = (q?.mutations?.length || 0) + (q?.receipts?.length || 0);
  const text = qLen > 0
    ? `还有 ${qLen} 项离线修改未同步，断开后仅保留在本机。确定断开？`
    : '断开后将切回本地模式，不再实时同步云端数据。';
  requestActionConfirm(ui, {
    key: 'disconnect-cloud',
    title: '断开云端连接',
    text,
    run: () => {
      ui.store.disconnectCloud();
      showToast(ui, '已切回本地模式');
    }
  });
}

function handleRevokeAgent(ui, btn) {
  const agentId = btn.dataset.revokeAgent;
  const linked = (ui.store.getState().todos || []).filter(
    (t) => t.assignee === agentId && isTodoActive(t)
  ).length;
  requestActionConfirm(ui, {
    key: `revoke-agent:${agentId}`,
    title: '停用 Agent',
    text: `停用后 ${linked} 个关联定时任务将暂停投递。`,
    run: () => runSafely(ui, ui.store.revokeAgent(agentId), '已停用', {
      trigger: btn
    })
  });
}

export const SETTINGS_CLICK_HANDLERS = [
  ['[data-enable-agent]', handleEnableAgent],
  ['[data-check-app-update]', handleCheckAppUpdate],
  ['[data-install-app-update]', handleInstallAppUpdate],
  ['[data-dismiss-app-update]', (ui) => ui.store.dismissAppUpdate()],
  ['[data-open-settings]', (ui) => ui.navigate?.('settings')],
  ['[data-set-theme]', (ui, btn) => ui.store.setTheme(btn.dataset.setTheme)],
  ['[data-set-duration]', (ui, btn) => {
    const dur = Number(btn.dataset.setDuration);
    ui.prefs.defaultDuration = dur;
    saveUiPrefs(ui.storage, ui.prefs);
    ui.store.setViewState({ defaultDuration: dur });
  }],
  ['[data-set-default-reminder]', (ui, btn) => {
    const reminder = btn.dataset.setDefaultReminder;
    ui.prefs.defaultReminder = reminder;
    saveUiPrefs(ui.storage, ui.prefs);
    ui.store.setViewState({ defaultReminder: reminder });
  }],
  ['[data-toggle-motion]', (ui) => {
    ui.store.setViewState({ motionOff: !ui.store.getState().motionOff });
  }],
  ['[data-copy-diagnostics]', (ui, btn) => {
    handleCopyDiagnostics(ui, btn);
  }],
  ['[data-perm-test-ring]', (ui, btn) => runSafely(
    ui, ui.store.triggerTestAlarm(), '已触发测试响铃', { trigger: btn }
  )],
  ['[data-perm-test-lockscreen]', (ui, btn) => runSafely(
    ui,
    ui.store.triggerTestAlarm(10),
    '已预约 10 秒后响铃，请按电源键锁屏验证',
    { trigger: btn }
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
  ['[data-disconnect-cloud]', handleDisconnectCloud],
  ['[data-open-agent]', (ui) => ui.openModal('agent', null)],
  ['[data-edit-agent]', (ui, btn) => ui.openModal(
    'agent', btn.dataset.editAgent
  )],
  ['[data-revoke-agent]', handleRevokeAgent]
];
