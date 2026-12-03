import assert from 'node:assert/strict';

import {
  ALARM_EXECUTED
} from '../../apps/calendar/src/domain/calendar-model.js';
import { addDaysIso } from '../../apps/calendar/src/domain/date-time.js';
import { createAppStore } from '../../apps/calendar/src/state/app-store.js';
import {
  renderSettingsView
} from '../../apps/calendar/src/ui/settings-view.js';
import { countHero, waitForStore } from './eval_web_utils.mjs';

function createGatedWebSocket(state) {
  return class GatedWebSocket {
    constructor(url) {
      if (!state.online) {
        this.listeners = { close: [] };
        queueMicrotask(() => {
          for (const fn of this.listeners.close) {
            fn({ code: 1006, reason: 'Offline' });
          }
        });
        return;
      }
      const real = new globalThis.WebSocket(url);
      state.activeSocket = real;
      return real;
    }

    addEventListener(type, fn) {
      if (this.listeners?.[type]) {
        this.listeners[type].push(fn);
      }
    }

    close() {}
  };
}

function createMobileEvalBridge() {
  const armedCalls = [];
  const state = { online: true, activeSocket: null };
  const plugin = {
    syncAlarms: async ({ alarms }) => {
      armedCalls.push(alarms);
      return {
        results: alarms.map((item) => ({
          alarmKey: item.alarmKey,
          entityType: item.entityType,
          entityId: item.entityId,
          status: ALARM_EXECUTED,
          nextTriggerMs: Date.now() + 3600000
        }))
      };
    },
    drainRingingEvents: async () => ({ events: [] }),
    checkPermissions: async () => ({
      exactAlarm: true,
      notifications: true,
      fullScreenIntent: false,
      batteryOptimization: true
    }),
    openPermissionSettings: async ({ target }) => ({ opened: true, target })
  };
  const fetchImpl = (url, init) => (
    state.online
      ? globalThis.fetch(url, init)
      : Promise.reject(new TypeError('Mobile offline'))
  );
  const gatedSocketCtor = createGatedWebSocket(state);
  return { armedCalls, state, plugin, fetchImpl, gatedSocketCtor };
}

async function assertOfflineMobileCreateAndFlush(mob, mobileStore, webStore) {
  mob.state.online = false;
  mob.state.activeSocket?.close(1000, 'Simulated airplane mode');
  await waitForStore(
    mobileStore,
    (st) => st.connectionStatus !== 'online',
    'mobileStore enters offline/reconnecting mode'
  );
  const futureDate = addDaysIso(webStore.getState().todayIso, 3);
  const offlineTodo = await mobileStore.saveTodo({
    text: 'Android Airplane Mode Locked Alarm',
    assignee: '@me',
    schedule_kind: 'once',
    time_hhmm: '06:50',
    once_date: futureDate,
    locked: true
  });
  await waitForStore(
    mobileStore,
    (st) => {
      const td = st.todos.find((t) => t.todo_id === offlineTodo.todo_id);
      return td?.alarm_status === ALARM_EXECUTED;
    },
    'PocketAlarm arms offline todo immediately'
  );
  assert.ok(
    mob.armedCalls.at(-1).some(
      (a) => a.alarmKey === `todo:${offlineTodo.todo_id}`
    )
  );
  mob.state.online = true;
  await waitForStore(
    webStore,
    (st) => {
      const td = st.todos.find((t) => t.todo_id === offlineTodo.todo_id);
      return Boolean(td?.locked && td?.alarm_status === ALARM_EXECUTED);
    },
    'webStore receives flushed LOCK_OVERRIDE + EXECUTED receipt'
  );
}

export async function verifyNativeMobileOfflineFlush(
  baseUrl, namespace, webStore
) {
  const mob = createMobileEvalBridge();
  const mobileStore = createAppStore({
    isNativeAndroid: true,
    nativeAlarmPlugin: mob.plugin,
    fetchImpl: mob.fetchImpl,
    WebSocketImpl: mob.gatedSocketCtor,
    reconnectBaseMs: 120
  });
  try {
    await waitForStore(
      mobileStore,
      (st) => Boolean(st.nativePermissions?.exactAlarm),
      'mobileStore loads nativePermissions'
    );
    const preLinkSettings = renderSettingsView(mobileStore.getState());
    assert.equal(countHero(preLinkSettings), 1);
    assert.ok(preLinkSettings.includes('id="cloud-link-form"'));
    assert.ok(preLinkSettings.includes('id="cloud-ns-input"'));
    assert.ok(preLinkSettings.includes('DEVICE ALARM PERMISSIONS (4)'));

    await mobileStore.connectCloud({ baseUrl, namespace, source: 'local' });
    assert.equal(mobileStore.getState().identity.kind, 'namespace');
    assert.equal(mobileStore.getState().identity.source, 'local');
    await assertOfflineMobileCreateAndFlush(mob, mobileStore, webStore);
  } finally {
    mobileStore.destroy();
  }
}
