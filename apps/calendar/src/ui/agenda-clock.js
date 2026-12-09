import {
  formatCountdownText,
  localDateTimeMs,
  pad2
} from '../domain/date-time.js';
export function resolveHeroHeadLabel(pct, remainText) {
  const prefix = pct >= 90 ? '即将结束' : '进行中';
  return `${prefix} · 还剩 ${remainText}`;
}

function occurrenceKey(ev) {
  return `event:${ev.event_id}@${ev.instance_date}`;
}

function isEventEnded(ev, nowMs) {
  return !ev.all_day && localDateTimeMs(ev.instance_date, ev.end_hhmm) < nowMs;
}

function resolveHeroSlot(todayList, nowMs) {
  const timed = todayList.find(
    (ev) => !ev.all_day && !isEventEnded(ev, nowMs)
  );
  return { next: timed || todayList.find((ev) => ev.all_day) || null };
}

export function buildAgendaTimeSignature(state, nowMs) {
  const parts = [];
  for (const ev of state.todayEvents || []) {
    const start = ev.all_day
      ? 1
      : Number(localDateTimeMs(ev.instance_date, ev.start_hhmm) <= nowMs);
    const end = ev.all_day
      ? 0
      : Number(localDateTimeMs(ev.instance_date, ev.end_hhmm) < nowMs);
    parts.push(`${ev.event_id}:${start}${end}`);
  }
  return `${state.page}|${state.agendaDayOffset || 0}|${parts.join(',')}`;
}

function resolveHeroClock(next, nowMs) {
  const startMs = localDateTimeMs(next.instance_date, next.start_hhmm);
  const endMs = localDateTimeMs(next.instance_date, next.end_hhmm);
  if (next.all_day) {
    return { head: '全天日程 · 今天', pct: null };
  }
  if (startMs > nowMs) {
    return {
      head: `<b>${formatCountdownText(startMs - nowMs)}</b> 后开始`,
      pct: null
    };
  }
  const span = Math.max(1, endMs - startMs);
  const pct = Math.min(100, Math.max(0, ((nowMs - startMs) / span) * 100));
  const rounded = Math.round(pct);
  return {
    head: resolveHeroHeadLabel(rounded, formatCountdownText(endMs - nowMs)),
    pct: rounded
  };
}

function syncHeroDom(content, next, nowMs) {
  const hero = content.querySelector('.hero[data-item-key]');
  if (!hero || hero.getAttribute('data-item-key') !== occurrenceKey(next)) {
    return false;
  }
  const clock = resolveHeroClock(next, nowMs);
  const kicker = hero.querySelector('.t-minus');
  const nextKicker = `<i class="dot mark"></i>${clock.head}`;
  if (kicker && kicker.innerHTML !== nextKicker) {
    kicker.innerHTML = nextKicker;
  }
  const track = hero.querySelector('.progress-track');
  const fill = hero.querySelector('.progress-fill');
  if (clock.pct !== null && track && fill) {
    track.setAttribute('aria-valuenow', String(clock.pct));
    fill.style.transform = `scaleX(${(clock.pct / 100).toFixed(3)})`;
  }
  return true;
}

export function syncAgendaMinuteDom(ui, nowMs = Date.now()) {
  const state = ui.store.getState();
  if (state.page !== 'agenda' || ui.quickCard || ui.agendaDayOffset) {
    return false;
  }
  const sig = buildAgendaTimeSignature(state, nowMs);
  const content = ui.doc?.querySelector?.('#content');
  if (!content || ui.lastAgendaSig !== sig) {
    ui.lastAgendaSig = sig;
    return false;
  }
  const slot = resolveHeroSlot(state.todayEvents, nowMs);
  if (slot.next && !syncHeroDom(content, slot.next, nowMs)) {
    return false;
  }
  const now = new Date(nowMs);
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const nowLabel = content.querySelector('.now-line span');
  if (nowLabel && nowLabel.textContent !== `now ${hhmm}`) {
    nowLabel.textContent = `now ${hhmm}`;
    content.querySelector('.now-line')
      ?.setAttribute('aria-label', `当前时间 ${hhmm}`);
  }
  return true;
}
