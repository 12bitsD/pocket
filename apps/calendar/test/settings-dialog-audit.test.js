import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { showToast } from '../src/ui/mobile-ux.js';
import {
  formatEndpointHost,
  renderSettingsView,
  resolveEffectiveTheme
} from '../src/ui/settings-view.js';

const ENGLISH_LEAKS = [
  'POCKET CLOUD LINK',
  'DEVICE ALARM PERMISSIONS',
  'BOUND AGENTS',
  'CLOUD URL',
  'NAMESPACE',
  'READY',
  'REQUIRED',
  'INACTIVE',
  '>ACTIVE<',
  'ns/',
  'seq #'
];

function makeState() {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 4, 9, 0, 0)
  });
  const base = store.getState();
  store.destroy();
  return {
    ...base,
    nativePermissions: {
      exactAlarm: true,
      notifications: false,
      fullScreenIntent: true,
      batteryOptimization: true
    },
    agents: [{
      agent_id: '@work-agent',
      name: '工作助手',
      endpoint_url: 'https://agent.example.com/hook?token=secret123',
      active: true
    }]
  };
}

test('settings view uses Chinese labels without English status codes', () => {
  const html = renderSettingsView(makeState());
  for (const leak of ENGLISH_LEAKS) {
    assert.equal(html.includes(leak), false, `leaked ${leak}`);
  }
  assert.ok(html.includes('云端同步'));
  assert.ok(html.includes('设备闹钟权限'));
  assert.ok(html.includes('服务器地址'));
  assert.ok(html.includes('命名空间'));
});

test('agent list renders hairline rows and redacts endpoint query', () => {
  const html = renderSettingsView(makeState());
  assert.equal(html.includes('job-card'), false);
  assert.equal(html.includes('secret123'), false);
  assert.ok(html.includes('agent.example.com'));
  assert.equal(formatEndpointHost('https://a.co/x?k=1'), 'a.co');
});

test('theme supports follow-system and motion toggle row', () => {
  const html = renderSettingsView({ ...makeState(), theme: 'auto' });
  assert.ok(html.includes('data-set-theme="auto"'));
  assert.ok(html.includes('跟随系统'));
  assert.ok(html.includes('data-toggle-motion'));
  assert.equal(resolveEffectiveTheme('auto', true), 'black');
  assert.equal(resolveEffectiveTheme('auto', false), 'white');
  assert.equal(resolveEffectiveTheme('white', true), 'white');
});

test('showToast mirrors message into open top-layer dialog status', () => {
  const status = { textContent: '', hidden: true };
  const toast = {
    textContent: '',
    classList: { add() {}, remove() {} }
  };
  const dialog = { open: true, querySelector: () => status };
  const doc = {
    querySelector(sel) {
      if (sel === '#toast') {
        return toast;
      }
      if (sel === '#form-dialog') {
        return dialog;
      }
      return null;
    }
  };
  const ui = { doc, toastTimer: null };
  showToast(ui, '密钥不能为空');
  clearTimeout(ui.toastTimer);
  assert.equal(status.textContent, '密钥不能为空');
  assert.equal(status.hidden, false);
});
