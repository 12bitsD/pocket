import {
  computeMonthFetchRange,
  localDateIso,
  pad2
} from '../domain/date-time.js';
import { shouldBypassRpcOffline } from './offline-queue.js';
import {
  callSessionRpc,
  captureCloudSession,
  isCloudSessionCurrent
} from './session-guard.js';
import { hasScope, mergeMasterEvents } from './sync-reducer.js';

function resolveMonthSelectedDate(ctx, year, month, explicitDate) {
  if (explicitDate) {
    return explicitDate;
  }
  const prefix = `${year}-${pad2(month + 1)}-`;
  if (String(ctx.state.selectedDate || '').startsWith(prefix)) {
    return ctx.state.selectedDate;
  }
  const todayIso = localDateIso(0, ctx.clock());
  if (todayIso.startsWith(prefix)) {
    return todayIso;
  }
  return `${prefix}01`;
}

function fetchMonthEventsOnce(ctx, session, key, range) {
  const inflight = ctx.monthInflight || (ctx.monthInflight = new Map());
  let req = inflight.get(key);
  if (!req) {
    req = callSessionRpc(ctx, session, 'event.list', {
      start_date: range.startDate,
      end_date: range.endDate
    }).finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, req);
  }
  return req;
}

export async function refreshMonthRangeAction(ctx, monthSpec) {
  const targetYear = monthSpec.year;
  const targetMonth = monthSpec.month;
  const selectedDate = resolveMonthSelectedDate(
    ctx, targetYear, targetMonth, monthSpec.selectedDate
  );
  ctx.state = {
    ...ctx.state,
    selectedDate,
    viewYear: targetYear,
    viewMonth: targetMonth
  };
  ctx.notify();
  const canRead = ctx.state.mode === 'cloud' &&
    hasScope(ctx.state.identity, 'event.read');
  if (!canRead || shouldBypassRpcOffline(ctx, 'event', null)) {
    return;
  }
  const session = captureCloudSession(ctx);
  const range = computeMonthFetchRange(targetYear, targetMonth);
  const key = `${ctx.state.baseUrl}|${ctx.state.namespace}|${range.startDate}`;
  const res = await fetchMonthEventsOnce(ctx, session, key, range);
  if (!res || !isCloudSessionCurrent(ctx, session)) {
    return;
  }
  ctx.state = {
    ...ctx.state,
    masterEvents: mergeMasterEvents(ctx.state.masterEvents, res.events || [])
  };
  ctx.notify();
}
