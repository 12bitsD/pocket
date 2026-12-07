import {
  addDaysIso,
  localDateTimeMs,
  minutesToHhmm
} from '../domain/date-time.js';
import { runSafely, showToast } from './mobile-ux.js';

export function isPastLocalTime(ui, iso, hhmm) {
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const fireMs = localDateTimeMs(iso, hhmm);
  return !Number.isFinite(fireMs) || fireMs <= nowMs;
}

export function defaultAlarmDraft(nowMs, todayIso) {
  const now = new Date(nowMs);
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 15) / 10) * 10;
  if (slot >= 1440) {
    return {
      schedule: '明天',
      once_date: addDaysIso(todayIso, 1),
      time_hhmm: '07:30'
    };
  }
  return {
    schedule: '指定日期',
    once_date: todayIso,
    time_hhmm: minutesToHhmm(slot)
  };
}

export async function confirmInlineAlarm(ui, item, draft, trigger) {
  if (isPastLocalTime(ui, draft.once_date, draft.time_hhmm)) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天');
    return false;
  }
  const call = ui.store.saveTodo({
    todo_id: item.todo_id,
    assignee: '@me',
    schedule: draft.schedule,
    time_hhmm: draft.time_hhmm,
    once_date: draft.once_date,
    done: false,
    enabled: true,
    skip_next: false
  });
  const res = await runSafely(
    ui, call, `已设闹钟 · ${draft.time_hhmm}`, { trigger }
  );
  if (res) {
    ui.expandedItemKey = '';
    ui.inlineEdit = null;
  }
  return Boolean(res);
}

export function applyAlarmRelativeClick(ui, btn) {
  const draft = ui.inlineEdit?.draft;
  const mins = Number(btn.dataset.alarmRel);
  if (!draft || !Number.isFinite(mins) || mins <= 0) {
    return;
  }
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const target = new Date(nowMs + mins * 60_000);
  const pad = (n) => String(n).padStart(2, '0');
  const todayIso = ui.store.getState().todayIso;
  const iso = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-` +
    pad(target.getDate());
  draft.once_date = iso;
  draft.time_hhmm = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
  draft.showCalendar = false;
  if (iso === todayIso) {
    draft.schedule = '今天';
  } else if (iso === addDaysIso(todayIso, 1)) {
    draft.schedule = '明天';
  } else {
    draft.schedule = '指定日期';
  }
  ui.render();
}

export function applyAlarmDateClick(ui, btn) {
  const draft = ui.inlineEdit?.draft;
  if (!draft) {
    return;
  }
  const val = btn.dataset.alarmDate;
  const todayIso = ui.store.getState().todayIso;
  if (val === 'pick') {
    draft.showCalendar = !draft.showCalendar;
    draft.schedule = '指定日期';
  } else {
    draft.once_date = val;
    draft.showCalendar = false;
    draft.schedule = val === addDaysIso(todayIso, 1) ? '明天' : '今天';
  }
  ui.render();
}
