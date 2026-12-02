import assert from 'node:assert/strict';

import {
  CloudRpcError,
  createCloudClient
} from '../../apps/calendar/src/api/cloud-client.js';
import {
  ALARM_EXECUTED
} from '../../apps/calendar/src/domain/calendar-model.js';
import { addDaysIso } from '../../apps/calendar/src/domain/date-time.js';
import { createAppStore } from '../../apps/calendar/src/state/app-store.js';
import {
  renderAgendaView,
  renderMonthView
} from '../../apps/calendar/src/ui/agenda-month-view.js';
import {
  renderSettingsView
} from '../../apps/calendar/src/ui/settings-view.js';
import { renderTodoView } from '../../apps/calendar/src/ui/todo-view.js';
import {
  buildTtyBarHtml
} from '../../apps/calendar/src/ui/underlay.js';
import { verifyNativeMobileOfflineFlush } from './eval_mobile_web.mjs';
import { countHero, waitForStore } from './eval_web_utils.mjs';

async function verifyEventsAndViews(webStore) {
  const todayIso = webStore.getState().todayIso;
  const first = await webStore.saveEvent({
    event_date: todayIso,
    start_hhmm: '10:00',
    end_hhmm: '11:00',
    title: 'Web Eval Arch Sync',
    location: 'Room A',
    repeat_rule: 'none',
    reminder_policy: 'alarm'
  });
  const second = await webStore.saveEvent({
    event_date: todayIso,
    start_hhmm: '10:30',
    end_hhmm: '11:30',
    title: 'Web Eval Overlap Review',
    location: 'Room B',
    repeat_rule: 'none',
    reminder_policy: 'notify'
  });
  const state = webStore.getState();
  const refTime = Date.parse(`${todayIso}T08:00:00`);
  const agendaHtml = renderAgendaView(state, refTime);
  const monthHtml = renderMonthView(state);
  assert.ok(agendaHtml.includes('Web Eval Arch Sync'));
  assert.ok(agendaHtml.includes('Web Eval Overlap Review'));
  assert.ok(state.todayEvents.some((ev) => ev.alarm_status === 'QUEUED'));
  for (const eventId of [first.event_id, second.event_id]) {
    assert.equal(
      state.todayEvents.find((ev) => ev.event_id === eventId)?.has_conflict,
      true
    );
  }
  assert.ok(monthHtml.includes('Web Eval Arch Sync'));
  assert.ok(countHero(agendaHtml) <= 1);
  assert.equal(countHero(monthHtml), 0);
  assert.equal(countHero(renderTodoView(state)), 0);
  assert.equal(countHero(renderSettingsView(state)), 1);
}

async function verifyAlarmReceiptTransition(todoId, webStore, deviceStore) {
  await assert.rejects(
    () => webStore.saveTodo({
      todo_id: todoId,
      text: 'Web illegal overwrite'
    }),
    (err) => err instanceof CloudRpcError && err.code === 'CLOUD_LOCKED'
  );
  const ack = await deviceStore.sendAlarmReceipt({
    entityType: 'todo',
    entityId: todoId,
    status: ALARM_EXECUTED
  });
  assert.equal(ack.type, 'RECEIPT_ACK');
  await waitForStore(
    webStore,
    (st) => {
      const found = st.todos.find((t) => t.todo_id === todoId);
      return found?.alarm_status === ALARM_EXECUTED;
    },
    'webStore receives EXECUTED alarm_status'
  );
  const afterTodo = webStore.getState().todos.find(
    (todo) => todo.todo_id === todoId
  );
  assert.equal(afterTodo?.alarm_status, ALARM_EXECUTED);
}

async function verifyNamespaceLockAndReceipt(
  baseUrl, namespace, webStore, deviceStore
) {
  await deviceStore.connectCloud({ baseUrl, namespace, source: 'local' });
  assert.equal(deviceStore.getState().identity.kind, 'namespace');
  assert.equal(deviceStore.getState().identity.source, 'local');

  const futureDate = addDaysIso(webStore.getState().todayIso, 2);
  const created = await deviceStore.saveTodo({
    text: 'HostEval Locked Alarm',
    assignee: '@me',
    schedule_kind: 'once',
    time_hhmm: '07:15',
    once_date: futureDate,
    locked: true
  });
  await waitForStore(
    webStore,
    (st) => st.todos.some((t) => t.todo_id === created.todo_id),
    'webStore receives locked @me todo'
  );
  const beforeTodo = webStore.getState().todos.find(
    (todo) => todo.todo_id === created.todo_id
  );
  assert.equal(beforeTodo?.alarm_status, 'QUEUED');
  assert.equal(beforeTodo?.locked, true);
  await verifyAlarmReceiptTransition(created.todo_id, webStore, deviceStore);
}

async function verifyAgentScopedWriteSync(baseUrl, namespace, webStore) {
  await webStore.saveAgent({
    agentId: '@host-eval-agent',
    name: 'Host Eval Agent',
    endpointUrl: 'http://127.0.0.1:19876',
    credential: 'sec_host_eval_123'
  });
  await webStore.saveAgent({
    agentId: '@host-eval-agent',
    name: 'Host Eval Agent Renamed',
    endpointUrl: 'http://127.0.0.1:19876',
    credential: ''
  });
  const [m1, minted] = await Promise.all([
    webStore.setAgentScopeGrant('@host-eval-agent', { canRead: true }),
    webStore.setAgentScopeGrant('@host-eval-agent', { canWrite: true })
  ]);
  void m1;
  assert.equal(minted.agent_id, '@host-eval-agent');
  assert.equal(minted.canWrite, true);

  const agentClient = createCloudClient({
    getSession: () => ({ baseUrl, namespace, source: 'agent' })
  });
  const todayIso = webStore.getState().todayIso;
  const agentEv = await agentClient.callRpc('event.set', {
    event_date: todayIso,
    start_hhmm: '16:00',
    end_hhmm: '16:45',
    title: 'Agent Scheduled Briefing',
    location: 'Automated',
    repeat_rule: 'none',
    reminder_policy: 'notify',
    reminder_offset_minutes: 10
  });
  await waitForStore(
    webStore,
    (st) => st.todayEvents.some((e) => e.event_id === agentEv.event_id),
    'webStore receives agent event via SYNC_PUSH'
  );
  const agendaHtml = renderAgendaView(
    webStore.getState(), Date.parse(`${todayIso}T08:00:00`)
  );
  assert.ok(agendaHtml.includes('Agent Scheduled Briefing'));
  assert.equal(
    webStore.getState().masterEvents.find(
      (ev) => ev.event_id === agentEv.event_id
    )?.source,
    'agent'
  );
}

async function adminRpc(baseUrl, namespace, bootstrapToken, method, params) {
  // Retained management surface: the bootstrap key is sent as an explicit
  // Bearer header via raw fetch. The normal cloud client never sends
  // Authorization, so admin calls must not go through createCloudClient.
  const res = await globalThis.fetch(`${baseUrl}/v1/rpc/${method}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${bootstrapToken}`,
      'Content-Type': 'application/json',
      'X-Pocket-Namespace': namespace
    },
    body: JSON.stringify({
      params: params || {},
      source: 'web',
      request_id: `eval_${Date.now()}_${Math.random().toString(16).slice(2)}`
    })
  });
  const payload = await res.json();
  assert.equal(res.status, 200, `${method} failed: ${JSON.stringify(payload)}`);
  return payload.data;
}

async function verifyAdminTokenSurface(baseUrl, namespace, bootstrapToken) {
  const status = await adminRpc(
    baseUrl, namespace, bootstrapToken, 'auth.status', {}
  );
  assert.equal(status.kind, 'bootstrap');
  const minted = await adminRpc(
    baseUrl, namespace, bootstrapToken, 'token.create',
    { kind: 'web', label: 'HostEvalAdminCompat' }
  );
  assert.ok(minted.token.startsWith('pck_'));
  const revoked = await adminRpc(
    baseUrl, namespace, bootstrapToken, 'token.revoke',
    { token_id: minted.token_id }
  );
  assert.equal(revoked.revoked, true);
}

async function runHostWebEval(baseUrl, bootstrapToken) {
  const namespace = process.env.POCKET_EVAL_NAMESPACE || 'default';
  await verifyAdminTokenSurface(baseUrl, namespace, bootstrapToken);
  const webStore = createAppStore({ reconnectBaseMs: 200 });
  const deviceStore = createAppStore({ reconnectBaseMs: 200 });
  try {
    await webStore.connectCloud({ baseUrl, namespace, source: 'web' });
    assert.equal(webStore.getState().connectionStatus, 'online');
    assert.ok(buildTtyBarHtml(webStore.getState()).statHtml.includes('ONLINE'));

    await verifyEventsAndViews(webStore);
    await verifyNamespaceLockAndReceipt(
      baseUrl, namespace, webStore, deviceStore
    );
    await verifyAgentScopedWriteSync(baseUrl, namespace, webStore);
    await verifyNativeMobileOfflineFlush(baseUrl, namespace, webStore);
  } finally {
    webStore.destroy();
    deviceStore.destroy();
  }
}

async function main() {
  const env = process.env;
  const baseUrl = env.POCKET_EVAL_URL;
  const token = env.POCKET_EVAL_TOKEN;
  if (!baseUrl || !token) {
    throw new Error('POCKET_EVAL_URL and POCKET_EVAL_TOKEN are required');
  }
  await runHostWebEval(baseUrl, token);
  console.log(JSON.stringify({ ok: true, gate: 'eval_web.mjs' }));
}

main();
