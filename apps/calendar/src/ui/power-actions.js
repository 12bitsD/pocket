import {
  addDaysIso,
  localDateTimeMs,
  toMinutes
} from '../domain/date-time.js';
import {
  buildIcsExport,
  findNextFreeSlot
} from '../domain/schedule-tools.js';
import { reconcileFragment } from './dom-reconcile.js';
import { applyQuickCardDuration } from './quick-card-time.js';
import { renderSearchResultsHtml } from './search-view.js';

const SEARCH_DEBOUNCE_MS = 80;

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

export function parseSearchGotoTarget(raw) {
  const text = String(raw || '');
  const colon = text.indexOf(':');
  if (colon < 0) {
    return { kind: '', id: '', dateIso: '' };
  }
  const kind = text.slice(0, colon);
  const rest = text.slice(colon + 1);
  const match = /^(.*):(\d{4}-\d{2}-\d{2})$/.exec(rest);
  return match
    ? { kind, id: match[1], dateIso: match[2] }
    : { kind, id: rest, dateIso: '' };
}

function handleSearchGoto(ui, raw) {
  const { kind, id, dateIso } = parseSearchGotoTarget(raw);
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

function renderSearchIntoDom(ui, query) {
  const box = ui.doc.querySelector('[data-search-results]');
  if (box && ui.store.getState().page === 'search') {
    reconcileFragment(box, renderSearchResultsHtml(ui.store.getState(), query));
  }
}

export function handleGlobalSearchInput(ui, el) {
  ui.searchQuery = el.value;
  clearTimeout(ui.searchTimer);
  if (!el.value.trim()) {
    renderSearchIntoDom(ui, '');
    return;
  }
  ui.searchTimer = setTimeout(() => {
    renderSearchIntoDom(ui, ui.searchQuery || '');
  }, SEARCH_DEBOUNCE_MS);
  ui.searchTimer?.unref?.();
}

export function selectEventsOnDate(state, iso) {
  const seen = new Set();
  const out = [];
  const pools = [state.todayEvents || [], state.monthEvents || []];
  for (const pool of pools) {
    for (const ev of pool) {
      const key = `${ev.event_id}@${ev.instance_date}`;
      if (ev.instance_date === iso && !seen.has(key)) {
        seen.add(key);
        out.push(ev);
      }
    }
  }
  return out;
}

export function findAdjacentEvents(state, item) {
  const iso = item.instance_date || item.event_date;
  const pool = selectEventsOnDate(state, iso).filter(
    (e) => e.event_id !== item.event_id && !e.all_day
  );
  const start = toMinutes(item.start_hhmm);
  const end = toMinutes(item.end_hhmm);
  let prev = null;
  let next = null;
  for (const e of pool) {
    if (toMinutes(e.end_hhmm) <= start &&
        (!prev || e.end_hhmm > prev.end_hhmm)) {
      prev = e;
    }
    if (toMinutes(e.start_hhmm) >= end &&
        (!next || e.start_hhmm < next.start_hhmm)) {
      next = e;
    }
  }
  return { prev, next };
}
