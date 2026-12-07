import {
  addDaysIso,
  localDateTimeMs,
  toMinutes
} from '../domain/date-time.js';
import {
  buildIcsExport,
  findNextFreeSlot
} from '../domain/schedule-tools.js';
import { applyQuickCardDuration } from './quick-card-time.js';
import { renderSearchResultsHtml } from './search-view.js';

function downloadTextFile(ui, filename, content, mime) {
  const win = ui.doc.defaultView;
  const url = win.URL.createObjectURL(new win.Blob([content], { type: mime }));
  const link = ui.doc.createElement('a');
  link.href = url;
  link.download = filename;
  ui.doc.body.appendChild(link);
  link.click();
  link.remove();
  win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
}

function handleExport(ui, format) {
  const st = ui.store.getState();
  const stamp = st.todayIso;
  if (format === 'ics') {
    const ics = buildIcsExport(st.masterEvents);
    downloadTextFile(ui, `pocket-${stamp}.ics`, ics, 'text/calendar');
    return `已导出 ${st.masterEvents.length} 场日程 (.ics)`;
  }
  const payload = JSON.stringify({
    exportedAt: new Date().toISOString(),
    events: st.masterEvents,
    todos: st.todos
  }, null, 2);
  downloadTextFile(ui, `pocket-${stamp}.json`, payload, 'application/json');
  return '备份文件已导出 (.json)';
}

function handlePurgeOld(ui) {
  const st = ui.store.getState();
  const cutoff = addDaysIso(st.todayIso, -90);
  const oldEvents = st.masterEvents.filter(
    (e) => e.repeat_rule === 'none' && e.event_date < cutoff
  );
  const oldTodos = st.todos.filter(
    (t) => t.done || (t.once_date && t.once_date < cutoff)
  );
  const calls = [
    ...oldEvents.map((e) => ui.store.removeEvent(e.event_id)),
    ...oldTodos.map((t) => ui.store.removeTodo(t.todo_id))
  ];
  if (calls.length === 0) {
    return Promise.resolve('没有需要清理的历史条目');
  }
  return Promise.all(calls).then(
    () => `已清理 ${calls.length} 条 90 天前的历史记录`
  );
}

function handleFindSlot(ui) {
  const card = ui.quickCard;
  if (!card || card.draft.route !== 'event') {
    return '请先选择日程类型';
  }
  const st = ui.store.getState();
  const draft = card.draft;
  const dur = Math.max(15, toMinutes(draft.end) - toMinutes(draft.start));
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const pool = [...(st.todayEvents || []), ...(st.monthEvents || [])];
  const slot = findNextFreeSlot(pool, draft.date, dur, nowMs);
  if (!slot) {
    return '当天已排满，请换个日期';
  }
  draft.start = slot.start;
  applyQuickCardDuration(draft, dur);
  return `已填入最近空档 ${slot.start}–${slot.end}`;
}

function handleSearchGoto(ui, raw) {
  const [kind, id, dateIso] = String(raw || '').split(':');
  if (kind === 'event' && dateIso) {
    ui.navigate?.('month');
    ui.store.setViewState({ focusDate: dateIso });
    ui.expandedItemKey = `event:${id}@${dateIso}`;
    ui.render();
    return;
  }
  ui.navigate?.('todo');
  ui.expandedItemKey = `todo:${id}`;
  ui.render();
}

export function handlePowerClick(ui, event) {
  const btn = event.target?.closest?.(
    '[data-open-search], [data-open-gallery], [data-search-goto], ' +
    '[data-export-data], [data-purge-old], [data-find-slot]'
  );
  if (!btn) {
    return false;
  }
  if (btn.dataset.openSearch !== undefined) {
    ui.navigate?.('search');
    return true;
  }
  if (btn.dataset.openGallery !== undefined) {
    ui.navigate?.('components');
    return true;
  }
  if (btn.dataset.searchGoto) {
    handleSearchGoto(ui, btn.dataset.searchGoto);
    return true;
  }
  if (btn.dataset.exportData) {
    return Promise.resolve(handleExport(ui, btn.dataset.exportData));
  }
  if (btn.dataset.purgeOld !== undefined) {
    return handlePurgeOld(ui);
  }
  if (btn.dataset.findSlot !== undefined) {
    return Promise.resolve(handleFindSlot(ui));
  }
  return null;
}

function resolveDueReminderKey(ev, nowMs, sent) {
  if (ev.reminder_policy !== 'notify' || ev.all_day) {
    return '';
  }
  const offset = Number(ev.reminder_offset_minutes ?? 10);
  const fireMs = localDateTimeMs(ev.instance_date, ev.start_hhmm) -
    offset * 60_000;
  const key = `${ev.event_id}@${ev.instance_date}`;
  const due = nowMs >= fireMs && nowMs - fireMs < 60_000;
  return due && !sent.has(key) ? key : '';
}

export function maybeNotifyWebReminder(state, nowMs, sent, notifCtor) {
  if (!notifCtor || notifCtor.permission !== 'granted' ||
      state.isNativeAndroid) {
    return;
  }
  for (const ev of state.todayEvents || []) {
    const key = resolveDueReminderKey(ev, nowMs, sent);
    if (!key) {
      continue;
    }
    sent.add(key);
    const loc = ev.location ? ` · ${ev.location}` : '';
    new notifCtor(ev.title || '日程提醒', {
      body: `${ev.start_hhmm} 开始${loc}`,
      tag: key
    });
  }
}

export function handleGlobalSearchInput(ui, el) {
  ui.searchQuery = el.value;
  const box = ui.doc.querySelector('[data-search-results]');
  if (box) {
    box.innerHTML = renderSearchResultsHtml(ui.store.getState(), el.value);
  }
}

export function findAdjacentEvents(state, item) {
  const iso = item.instance_date || item.event_date;
  const pool = (state.todayEvents || []).filter(
    (e) => e.instance_date === iso && e.event_id !== item.event_id
  );
  const start = toMinutes(item.start_hhmm);
  const before = pool.filter((e) => toMinutes(e.end_hhmm) <= start);
  const after = pool.filter((e) => toMinutes(e.start_hhmm) >=
    toMinutes(item.end_hhmm));
  return {
    prev: before.sort((a, b) => b.end_hhmm.localeCompare(a.end_hhmm))[0],
    next: after.sort((a, b) => a.start_hhmm.localeCompare(b.start_hhmm))[0]
  };
}
