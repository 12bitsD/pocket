import { Capacitor, registerPlugin } from '@capacitor/core';

import {
  isAlarmEvent,
  isSchedulableMeTodo
} from '../domain/local-mutations.js';
import { formatTodoWhenLabel } from '../domain/todo-presenters.js';

function isCapacitorAndroidRuntime() {
  if (typeof Capacitor === 'undefined') {
    return false;
  }
  const isNative = Boolean(Capacitor.isNativePlatform?.());
  return isNative && Capacitor.getPlatform?.() === 'android';
}

export function detectNativeAndroid(options) {
  if (options?.nativeAlarmPlugin || options?.isNativeAndroid) {
    return true;
  }
  return isCapacitorAndroidRuntime();
}

export function resolveAlarmPlugin(options) {
  if (options?.nativeAlarmPlugin) {
    return options.nativeAlarmPlugin;
  }
  if (isCapacitorAndroidRuntime()) {
    return registerPlugin('PocketAlarm');
  }
  return null;
}

export function resolveSurfacePlugin(options) {
  if (options?.nativeSurfacePlugin) {
    return options.nativeSurfacePlugin;
  }
  if (isCapacitorAndroidRuntime()) {
    return registerPlugin('PocketSurface');
  }
  return null;
}

const LAUNCH_ROUTES = Object.freeze({
  alarm: Object.freeze({ kind: 'todo', route: '@me', page: 'todo' }),
  todo: Object.freeze({ kind: 'todo', route: null, page: 'todo' }),
  event: Object.freeze({ kind: 'event', route: null, page: 'agenda' })
});

export function resolveLaunchRoute(action) {
  return LAUNCH_ROUTES[String(action || '').trim()] || null;
}

export function normalizePermissions(raw) {
  return {
    exactAlarm: Boolean(raw?.exactAlarm),
    notifications: Boolean(raw?.notifications),
    fullScreenIntent: Boolean(raw?.fullScreenIntent),
    batteryOptimization: Boolean(raw?.batteryOptimization),
    liveUpdatesSupported: Boolean(raw?.liveUpdatesSupported),
    liveUpdates: Boolean(raw?.liveUpdates)
  };
}

function mapTodoToNativeAlarm(todo, todayIso, defaultTz) {
  const when = formatTodoWhenLabel(todo, todayIso);
  return {
    alarmKey: `todo:${todo.todo_id}`,
    entityType: 'todo',
    entityId: String(todo.todo_id),
    title: String(todo.text || 'Pocket 闹钟'),
    subtitle: `${when} ${todo.time_hhmm}`,
    scheduleKind: todo.schedule_kind,
    timeHhmm: todo.time_hhmm,
    onceDate: todo.once_date || null,
    weeklyDow: todo.weekly_dow ?? null,
    repeatRule: null,
    eventDate: null,
    startHhmm: null,
    reminderOffsetMinutes: 0,
    timezone: todo.timezone || defaultTz,
    skipNext: Boolean(todo.skip_next),
    enabled: true,
    locked: Boolean(todo.locked)
  };
}

function mapEventToNativeAlarm(ev, defaultTz) {
  const start = ev.all_day ? '09:00' : ev.start_hhmm;
  const dayLabel = ev.all_day ? '全天' : ev.start_hhmm;
  return {
    alarmKey: `event:${ev.event_id}`,
    entityType: 'event',
    entityId: String(ev.event_id),
    title: String(ev.title || '日程强提醒'),
    subtitle: `${ev.event_date} ${dayLabel}`,
    scheduleKind: null,
    timeHhmm: null,
    onceDate: null,
    weeklyDow: null,
    repeatRule: ev.repeat_rule || 'none',
    eventDate: ev.event_date,
    startHhmm: start,
    repeatUntil: ev.repeat_until || null,
    excludedDates: ev.excluded_dates || [],
    reminderOffsetMinutes: Number(ev.reminder_offset_minutes ?? 15),
    timezone: defaultTz,
    skipNext: false,
    enabled: true,
    locked: false
  };
}

export function buildDesiredNativeAlarms(state, defaultTz) {
  const todos = (state.todos || [])
    .filter(isSchedulableMeTodo)
    .map((td) => mapTodoToNativeAlarm(td, state.todayIso, defaultTz));
  const events = (state.masterEvents || [])
    .filter(isAlarmEvent)
    .map((ev) => mapEventToNativeAlarm(ev, defaultTz));
  return [...todos, ...events].sort(
    (a, b) => a.alarmKey.localeCompare(b.alarmKey)
  );
}
