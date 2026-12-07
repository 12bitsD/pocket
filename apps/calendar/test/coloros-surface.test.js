import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { attachNativeAlarmBridge } from '../src/native/alarm-bridge.js';
import {
  normalizePermissions,
  resolveLaunchRoute
} from '../src/native/native-alarm-mapper.js';
import {
  attachSurfaceBridge,
  describeLiveUpdateResult,
  describePinWidgetResult,
  previewRemainingSeconds
} from '../src/native/surface-bridge.js';
import {
  buildPermissionsCardHtml,
  resolvePermissionItems
} from '../src/ui/settings-device.js';
import { renderSettingsView } from '../src/ui/settings-view.js';

const KT_ROOT = '../android/app/src/main/java/com/pocket/calendar/';

function readProjectFile(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

test('normalizePermissions carries live update support flags safely', () => {
  assert.deepEqual(normalizePermissions(null), {
    exactAlarm: false,
    notifications: false,
    fullScreenIntent: false,
    batteryOptimization: false,
    liveUpdatesSupported: false,
    liveUpdates: false
  });
  const full = normalizePermissions({
    exactAlarm: true,
    notifications: true,
    liveUpdatesSupported: true,
    liveUpdates: true
  });
  assert.equal(full.liveUpdatesSupported, true);
  assert.equal(full.liveUpdates, true);
});

test('settings fold adds fluid row only when supported', () => {
  const legacy = normalizePermissions({ exactAlarm: true });
  assert.equal(resolvePermissionItems(legacy).length, 4);
  assert.ok(buildPermissionsCardHtml(legacy).includes('设备闹钟权限 (4)'));
  assert.ok(!buildPermissionsCardHtml(legacy).includes('流体云实时通知'));

  const modern = normalizePermissions({
    exactAlarm: true,
    notifications: true,
    fullScreenIntent: true,
    batteryOptimization: true,
    liveUpdatesSupported: true,
    liveUpdates: false
  });
  const html = buildPermissionsCardHtml(modern);
  assert.ok(html.includes('设备闹钟权限 (5)'));
  assert.ok(html.includes('4/5 已就绪'));
  assert.ok(html.includes('流体云实时通知'));
  assert.ok(html.includes('data-perm-jump="liveUpdates"'));
  assert.ok(html.includes('data-perm-test-fluid'));
  assert.ok(html.includes('预览流体云'));

  const noBase = buildPermissionsCardHtml(
    normalizePermissions({ liveUpdatesSupported: true })
  );
  assert.ok(noBase.includes('需先开启通知'));
  assert.ok(!noBase.includes('data-perm-jump="liveUpdates"'));
  assert.ok(!html.includes('>已就绪</button>'));

  const active = buildPermissionsCardHtml(
    modern,
    null,
    1_000_000 + 42_000,
    1_000_000
  );
  assert.ok(active.includes('结束预览 · 42s'));
  assert.ok(active.includes('预览进行中'));

  const settingsHtml = renderSettingsView({
    mode: 'local',
    theme: 'white',
    agents: [],
    nativePermissions: modern
  });
  assert.ok(settingsHtml.includes('data-pin-widget'));
  assert.ok(!settingsHtml.includes('DEVICE ALARM PERMISSIONS'));
});

test('surface bridge formats honest preview and pin outcomes', () => {
  assert.ok(
    describeLiveUpdateResult({ started: true, liveUpdates: true })
      .includes('状态栏胶囊')
  );
  assert.ok(
    describeLiveUpdateResult({ started: true, liveUpdates: false })
      .includes('开启「流体云实时通知」')
  );
  assert.ok(
    describeLiveUpdateResult({ started: false, reason: 'notifications' })
      .includes('通知与铃声')
  );
  assert.ok(
    describeLiveUpdateResult({ started: false, reason: 'snooze_active' })
      .includes('贪睡倒计时')
  );
  assert.ok(
    describePinWidgetResult({ supported: false }).includes('卡片中心')
  );
  assert.ok(
    describePinWidgetResult({ supported: true, requested: true })
      .includes('确认框')
  );
});

test('surface bridge toggles preview and stops on demand', async () => {
  assert.equal(previewRemainingSeconds(15_000, 10_001), 5);
  assert.equal(previewRemainingSeconds(10_000, 10_000), 0);
  const calls = [];
  let previewEndMs = 0;
  const ctx = {
    state: { page: 'settings' },
    notify: () => {}
  };
  const bridge = attachSurfaceBridge(ctx, {
    nativeSurfacePlugin: {
      testLiveUpdate: async () => {
        calls.push('test');
        previewEndMs = Date.now() + 60_000;
        return { started: true, liveUpdates: true };
      },
      getSurfaceState: async () => ({
        previewActive: previewEndMs > Date.now(),
        previewEndMs
      }),
      stopLiveUpdate: async () => {
        calls.push('stop');
        previewEndMs = 0;
        return { stopped: true };
      },
      requestPinWidget: async () => {
        calls.push('pin');
        return { supported: true, requested: true };
      }
    }
  });
  assert.equal((await bridge.togglePreview()).started, true);
  assert.ok(ctx.state.fluidPreviewEndMs > Date.now());
  assert.equal((await bridge.togglePreview()).stopped, true);
  assert.equal(ctx.state.fluidPreviewEndMs, 0);
  assert.ok(describeLiveUpdateResult({ stopped: true }).includes('已结束'));
  assert.equal((await bridge.requestPinWidget()).requested, true);
  assert.deepEqual(calls, ['test', 'stop', 'pin']);
  bridge.destroy();
});

function restoreGlobalKey(key, value) {
  if (value === undefined) {
    delete globalThis[key];
    return;
  }
  globalThis[key] = value;
}

function installResumeWindowMock() {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const listeners = new Map();
  globalThis.window = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type)
  };
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  return {
    listeners,
    restore: () => {
      restoreGlobalKey('window', prevWin);
      restoreGlobalKey('document', prevDoc);
    }
  };
}

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 10));

function createResumeProbe(queue) {
  const stats = { seen: [], notifyCount: 0, permChecks: 0, surfaceSyncs: 0 };
  const ctx = {
    state: {},
    notify: () => {
      stats.notifyCount += 1;
    },
    timezone: 'Asia/Shanghai',
    surfaceBridge: {
      syncState: async () => {
        stats.surfaceSyncs += 1;
      }
    }
  };
  const storeApi = {
    getState: () => ({ todos: [], masterEvents: [] }),
    subscribe: () => () => {}
  };
  const nativeAlarmPlugin = {
    consumeLaunchAction: async () => ({ action: queue.shift() || '' }),
    checkPermissions: async () => {
      stats.permChecks += 1;
      return { exactAlarm: true };
    },
    drainRingingEvents: async () => ({ events: [] }),
    syncAlarms: async () => ({ results: [] })
  };
  return { ctx, storeApi, nativeAlarmPlugin, stats };
}

test('launch actions are consumed on cold boot and warm resume', async () => {
  const mock = installResumeWindowMock();
  try {
    const probe = createResumeProbe(['alarm', '', 'todo']);
    const bridge = attachNativeAlarmBridge(probe.ctx, probe.storeApi, {
      nativeAlarmPlugin: probe.nativeAlarmPlugin,
      onLaunchAction: (action) => probe.stats.seen.push(action)
    });
    await flushAsync();
    assert.deepEqual(probe.stats.seen, ['alarm']);
    assert.equal(probe.stats.notifyCount, 1);
    mock.listeners.get('focus')?.();
    mock.listeners.get('focus')?.();
    await flushAsync();
    assert.deepEqual(probe.stats.seen, ['alarm']);
    mock.listeners.get('focus')?.();
    await flushAsync();
    assert.deepEqual(probe.stats.seen, ['alarm', 'todo']);
    assert.equal(probe.stats.notifyCount, 1);
    assert.equal(probe.stats.permChecks, 3);
    assert.equal(probe.stats.surfaceSyncs, 3);
    bridge.destroy();
  } finally {
    mock.restore();
  }
});

test('Android manifest and notification factory declare Live Updates', () => {
  const manifestPath = '../android/app/src/main/AndroidManifest.xml';
  const manifest = readProjectFile(manifestPath);
  assert.ok(manifest.includes('POST_PROMOTED_NOTIFICATIONS'));
  assert.ok(manifest.includes('FluidAlertService'));
  assert.ok(manifest.includes('WidgetPinResultReceiver'));
  assert.ok(manifest.includes('@string/widget_next_alarm_label'));
  assert.ok(manifest.includes('@string/fgs_fluid_subtype'));
  assert.ok(!manifest.includes('Pocket 下个闹钟'));

  const factory = readProjectFile(`${KT_ROOT}AlertNotificationFactory.kt`);
  assert.ok(factory.includes('setRequestPromotedOngoing(true)'));
  assert.ok(factory.includes('setShortCriticalText'));
  assert.ok(factory.includes('setOnlyAlertOnce(true)'));
  assert.ok(factory.includes('pocket://ring/'));
  assert.ok(factory.includes('NotificationCompat.ProgressStyle'));
  assert.ok(!factory.includes('setColorized(true)'));
  assert.ok(!factory.includes('indeterminate'));

  const fluid = readProjectFile(`${KT_ROOT}FluidAlertService.kt`);
  const widget = readProjectFile(`${KT_ROOT}PocketWidgetProvider.kt`);
  assert.ok(!fluid.includes('setAlarmClock'));
  assert.ok(!widget.includes('setAlarmClock'));
  assert.ok(!fluid.includes('ACTION_STOP'));
  assert.ok(fluid.includes('cur.phase != FluidAlertPhase.SNOOZE'));
  assert.ok(fluid.includes('hiddenToken == sessionToken(spec)'));
  const pinReceiver = readProjectFile(`${KT_ROOT}WidgetPinResultReceiver.kt`);
  assert.ok(pinReceiver.includes('class WidgetPinResultReceiver'));
  const permsKt = readProjectFile(`${KT_ROOT}PermissionInspector.kt`);
  assert.ok(permsKt.includes('ACTION_CHANNEL_NOTIFICATION_SETTINGS'));

  const main = readProjectFile(`${KT_ROOT}MainActivity.kt`);
  assert.ok(main.includes('registerPlugin(PocketSurfacePlugin::class.java)'));
  assert.ok(main.includes('"todo" -> "todo"'));
});

test('snooze actions avoid fgRequired crash and preserve alarms', () => {
  const fluid = readProjectFile(`${KT_ROOT}FluidAlertService.kt`);
  assert.ok(!fluid.includes('ACTION_DISMISS_RINGING'));
  assert.ok(!fluid.includes('forwardToRinging'));
  assert.ok(fluid.includes('AlarmRingingService.recordOutcome('));
  assert.ok(!fluid.includes('clearSnoozeSchedule'));
  const dismissFn = /private fun handleDismiss[\s\S]*?\n    }/
    .exec(fluid)?.[0] || '';
  assert.ok(!dismissFn.includes('startForegroundService'));

  const ringing = readProjectFile(`${KT_ROOT}AlarmRingingService.kt`);
  const fgIdx = ringing.indexOf('startAlarmForeground(');
  const clearIdx = ringing.indexOf('clearSnoozeState(this, alarmKey)');
  assert.ok(fgIdx !== -1 && clearIdx > fgIdx);

  const plugin = readProjectFile(`${KT_ROOT}PocketSurfacePlugin.kt`);
  assert.ok(plugin.includes('active?.phase == FluidAlertPhase.SNOOZE'));
  assert.ok(plugin.includes('"snooze_active"'));

  const perms = readProjectFile(`${KT_ROOT}PermissionInspector.kt`);
  const baseFn = /private fun isNotificationReady[\s\S]*?\n    }/
    .exec(perms)?.[0] || '';
  assert.ok(!baseFn.includes('FluidAlertService.CHANNEL_ID'));

  const main = readProjectFile(`${KT_ROOT}MainActivity.kt`);
  const reqFn = /fun requestNotificationPermissionIfNeeded[\s\S]*?\n    }/
    .exec(main)?.[0] || '';
  assert.match(reqFn, /if \(granted\) \{\s+return false/);
});

test('launch routes close dialogs and leave settings first', () => {
  assert.deepEqual(resolveLaunchRoute('alarm'), {
    kind: 'todo',
    route: '@me',
    page: 'todo'
  });
  assert.deepEqual(resolveLaunchRoute('todo'), {
    kind: 'todo',
    route: null,
    page: 'todo'
  });
  assert.deepEqual(resolveLaunchRoute('event'), {
    kind: 'event',
    route: null,
    page: 'agenda'
  });
  assert.equal(resolveLaunchRoute('unknown'), null);

  const mainJs = readProjectFile('../src/main.js');
  const fn = /function openNativeLaunchCard[\s\S]*?\n}/.exec(mainJs)?.[0] || '';
  assert.ok(fn.includes("querySelector('#form-dialog')"));
  assert.ok(fn.includes('dialog.close()'));
  assert.ok(fn.includes('mainPages.includes(app.store.getState().page)'));
  assert.ok(fn.includes('navigateToPage(app, target.page'));
});

test('Android widget resources provide preview, countdown and actions', () => {
  const info = readProjectFile(
    '../android/app/src/main/res/xml/pocket_widget_info.xml'
  );
  assert.ok(info.includes('android:previewLayout="@layout/pocket_widget"'));
  assert.ok(info.includes('android:description='));

  const layout = readProjectFile(
    '../android/app/src/main/res/layout/pocket_widget.xml'
  );
  assert.ok(layout.includes('Chronometer'));
  assert.ok(layout.includes('widget_new_alarm'));
  assert.ok(layout.includes('widget_new_event'));
  assert.ok(layout.includes('widget_new_todo'));
  assert.ok(layout.includes('widget_empty_mark'));
  assert.ok(!layout.includes('widget_chip_bg'));

  const shortcuts = readProjectFile(
    '../android/app/src/main/res/xml/shortcuts.xml'
  );
  assert.ok(shortcuts.includes('pocket://create/todo'));
});
