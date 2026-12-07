import {
  addDaysIso,
  escapeHtml,
  formatDurationLabel,
  minutesToHhmm,
  pad2,
  toMinutes
} from '../domain/date-time.js';
import { isTodoActive } from '../domain/todo-model.js';
import { CARET_DOWN_ICON, CLOSE_ICON } from './icons.js';
import {
  buildDatePanelHtml,
  buildFineStepPairHtml,
  buildTimeWheelHtml
} from './picker-views.js';
import { resolveQuickDateToken } from './gesture-actions.js';
import { buildOptionsFooterHtml } from './quick-card-more.js';

export { formatDurationLabel };

function formatDateChipLabel(iso, todayIso) {
  if (!iso) {
    return '不限日期';
  }
  if (iso === todayIso) {
    return '今天';
  }
  if (iso === addDaysIso(todayIso, 1)) {
    return '明天';
  }
  if (iso === addDaysIso(todayIso, 2)) {
    return '后天';
  }
  const [, m, d] = iso.split('-');
  return `${Number(m)}月${Number(d)}日`;
}

function resolveRouteLabel(route, state) {
  if (route === 'event') {
    return '日程';
  }
  if (route === '@me') {
    return '@me 响铃';
  }
  if (route === 'none') {
    return '仅待办';
  }
  const ag = state.agents.find((a) => a.agent_id === route);
  return ag?.name ? `${route}` : route;
}

function resolveCardTitle(card) {
  if (!card.editId) {
    return card.draft.route === '@me' ? '定闹钟' : '新建';
  }
  return card.kind === 'event' ? '编辑日程' : '编辑待办';
}

function buildRouteMenuHtml(state, card) {
  const locked = card.kind === 'event' && Boolean(card.editId);
  if (!card.routeMenuOpen || locked) {
    return '';
  }
  const pairs = [];
  if (!card.editId) {
    pairs.push(['event', '日程']);
  }
  pairs.push(['none', '仅待办'], ['@me', '@me 响铃']);
  for (const ag of state.agents.filter((a) => a.active !== false)) {
    pairs.push([ag.agent_id, ag.agent_id]);
  }
  const items = pairs.map(([val, label]) => {
    const on = card.draft.route === val;
    return `<button type="button" class="${on ? 'on' : ''}" ` +
      `aria-pressed="${on}" data-qc-route="${escapeHtml(val)}">` +
      `${escapeHtml(label)}</button>`;
  }).join('');
  return `<div class="qc-menu" role="group" aria-label="选择条目类型">${items}</div>`;
}

const TIME_CHIP_PRESETS = Object.freeze(['09:00', '14:00', '18:00']);

export function resolveTimeChipPresets(nowMs, dateIso, todayIso) {
  if (dateIso && todayIso && dateIso < todayIso) {
    return [];
  }
  if (dateIso && todayIso && dateIso > todayIso) {
    return [...TIME_CHIP_PRESETS];
  }
  const dt = new Date(nowMs ?? Date.now());
  const nowHhmm = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  const slots = [];
  const first = (dt.getHours() + 1) * 60;
  for (let mins = first; mins <= 23 * 60 + 30; mins += 30) {
    slots.push(minutesToHhmm(mins));
  }
  return slots.filter((t) => t > nowHhmm).slice(0, 3);
}
const DURATION_CHIPS = Object.freeze([
  [30, '30分钟'],
  [60, '1小时'],
  [120, '2小时'],
  [180, '3小时']
]);

function buildFineStepHtml() {
  return buildFineStepPairHtml('qc-time', 'data-pick-min-step');
}

function buildEventTimeHeadHtml(draft, timeTarget) {
  const target = timeTarget || 'start';
  const dur = formatDurationLabel(draft.start, draft.end);
  return `<div class="seg-tray qc-time-targets" role="tablist">
    <button type="button" class="${target === 'start' ? 'on' : ''}"
      data-qc-time-target="start" aria-selected="${target === 'start'}">开始 ` +
      `<span class="mono" data-qc-start-label>${escapeHtml(draft.start)}</span></button>
    <button type="button" class="${target === 'end' ? 'on' : ''}"
      data-qc-time-target="end" aria-selected="${target === 'end'}">结束 ` +
      `<span class="mono" data-qc-end-label>${escapeHtml(draft.end)}</span>` +
      `<em data-qc-dur-label>· ${dur}</em></button>
  </div>`;
}

function buildSingleTimeHeadHtml(draft) {
  const period = Number(draft.start.split(':')[0]) < 12 ? '上午' : '下午';
  return `<div class="picker-readout-group">
    <span class="picker-readout" data-time-readout="qc-time">` +
      `${escapeHtml(draft.start)}</span>
    <span class="picker-period" data-time-period="qc-time">${period}</span>
  </div>`;
}

function buildTimePanelSectionHtml(card, nowMs, todayIso) {
  if (!card.timeOpen) {
    return '';
  }
  const isEvent = card.draft.route === 'event';
  const isEnd = isEvent && card.timeTarget === 'end';
  const activeVal = isEnd ? card.draft.end : card.draft.start;
  const head = isEvent
    ? buildEventTimeHeadHtml(card.draft, card.timeTarget)
    : buildSingleTimeHeadHtml(card.draft);
  const startMins = toMinutes(card.draft.start || '00:00');
  const durChips = DURATION_CHIPS.map(([mins, label]) => {
    const over = startMins + mins > 23 * 60 + 45;
    const dis = isEnd && over ? ' disabled' : '';
    return `<button class="picker-preset-btn" type="button"${dis} ` +
      `data-qc-dur="${mins}">${label}</button>`;
  }).join('');
  const presets = isEnd
    ? []
    : resolveTimeChipPresets(nowMs, card.draft.date, todayIso);
  const wheel = buildTimeWheelHtml('qc-time', activeVal, {
    stepAttr: isEnd ? 'data-qc-end-step' : 'data-qc-step',
    presets,
    extraChipsHtml: isEnd ? durChips : '',
    fineStepHtml: buildFineStepHtml(),
    doneAttr: 'data-qc-action="time-done"'
  });
  return `<div class="qc-time-panel" data-wheel-slot="qc-time">
    <div class="qc-time-head">${head}</div>
    ${wheel}
  </div>`;
}

const ONCE_REPEATS = Object.freeze(['今天', '明天', '指定日期']);

const DATE_TOKENS = Object.freeze([
  ['0', '今天'],
  ['1', '明天'],
  ['2', '后天'],
  ['next-mon', '下周一'],
  ['next-sat', '下周末']
]);

function buildDateChipsHtml(draft, todayIso, calendarOpen) {
  if (calendarOpen) {
    return '';
  }
  const chips = DATE_TOKENS.map(([tok, label]) => {
    const active = Boolean(draft.date) &&
      draft.date === resolveQuickDateToken(tok, todayIso);
    return `<button type="button" class="${active ? 'on' : ''}" ` +
      `aria-pressed="${active}" data-qc-date-token="${tok}">${label}</button>`;
  }).join('');
  let clear = '';
  if (draft.route === 'none' && draft.date) {
    clear = '<button type="button" data-qc-action="clear-date">清除</button>';
  } else if (draft.route !== 'none' && draft.date !== todayIso) {
    clear = '<button type="button" data-qc-date-token="0">回到今天</button>';
  }
  return `<div class="mini-days">${chips}` +
    `<button type="button" data-qc-action="calendar" ` +
    `aria-expanded="${Boolean(calendarOpen)}">选日期</button>${clear}</div>`;
}

export function formatWhenRowParts(draft, todayIso) {
  const dateLabel = escapeHtml(formatDateChipLabel(draft.date, todayIso));
  if (draft.route === 'event') {
    if (draft.allDay) {
      return { mainHtml: `${dateLabel} · 全天`, durText: '全天' };
    }
    return {
      mainHtml:
        `${dateLabel} · ${escapeHtml(draft.start)}` +
        `<span class="sep">–</span>${escapeHtml(draft.end)}`,
      durText: formatDurationLabel(draft.start, draft.end)
    };
  }
  const once = !draft.repeat || ONCE_REPEATS.includes(draft.repeat);
  let durText = '准点触发';
  if (draft.route === '@me') {
    durText = once ? '单次响铃' : '周期响铃';
  }
  return {
    mainHtml: `${dateLabel} · ${escapeHtml(draft.start)}`,
    durText
  };
}

function buildAllDayToggleHtml(draft) {
  if (draft.route !== 'event') {
    return '';
  }
  return '<button class="ghost-chip" type="button" ' +
    `data-qc-action="toggle-all-day" aria-pressed="${Boolean(draft.allDay)}">` +
    '全天</button>';
}

function collectDatePanelDots(state) {
  const dotDates = new Set();
  const strongDates = new Set();
  const mark = (iso, strong) => {
    if (!iso) {
      return;
    }
    dotDates.add(iso);
    if (strong) {
      strongDates.add(iso);
    }
  };
  for (const ev of state.monthEvents || []) {
    mark(ev.instance_date, ev.reminder_policy === 'alarm');
  }
  for (const ev of state.masterEvents || []) {
    mark(ev.event_date, ev.reminder_policy === 'alarm');
  }
  for (const td of state.todos || []) {
    if (isTodoActive(td)) {
      mark(td.once_date, td.assignee === '@me');
    }
  }
  return { dotDates, strongDates };
}

function buildWhenSectionHtml(state, card, nowMs) {
  const draft = card.draft;
  const dots = card.calendarOpen ? collectDatePanelDots(state) : {};
  if (draft.route === 'none') {
    const dateLabel = formatDateChipLabel(draft.date, state.todayIso);
    const cal = card.calendarOpen
      ? buildDatePanelHtml('qc-date', draft.date, state.todayIso, dots)
      : '';
    return `<button class="mini-when-row" type="button" data-qc-action="time">
      <span class="mini-when-main">${escapeHtml(dateLabel)} · 无时间</span>` +
      '<span class="mini-dur">仅待办</span>' +
    `</button>
    ${buildDateChipsHtml(draft, state.todayIso, card.calendarOpen)}
    ${cal}`;
  }
  const parts = formatWhenRowParts(draft, state.todayIso);
  const cal = card.calendarOpen
    ? buildDatePanelHtml('qc-date', draft.date, state.todayIso, dots)
    : '';
  const showDur = draft.route === 'event' && !draft.allDay;
  const durIcon = showDur ? CARET_DOWN_ICON : '';
  const durBtn = draft.route === 'event' && !draft.allDay
    ? '<button class="mini-dur" type="button" data-qc-action="cycle-dur" ' +
      `aria-label="切换时长，当前 ${parts.durText}">${parts.durText}${durIcon}</button>`
    : `<span class="mini-dur">${parts.durText}</span>`;
  return `<div class="mini-when-line">
      <button class="mini-when-row" type="button" data-qc-action="time">
        <span class="mini-when-main" data-qc-when-main>${parts.mainHtml}</span>
      </button>
      ${buildAllDayToggleHtml(draft)}
      ${durBtn}
    </div>
    ${buildTimePanelSectionHtml(card, nowMs, state.todayIso)}
    ${buildDateChipsHtml(draft, state.todayIso, card.calendarOpen)}
    ${cal}`;
}

export function buildQuickCardHtml(ui) {
  const card = ui.quickCard;
  if (!card) {
    return '';
  }
  const state = ui.store.getState();
  const label = resolveRouteLabel(card.draft.route, state);
  const dis = card.draft.title.trim() ? '' : 'disabled';
  const lockRoute = card.kind === 'event' && Boolean(card.editId);
  const routeDis = lockRoute ? 'disabled' : '';
  const routeIcon = lockRoute ? '' : CARET_DOWN_ICON;
  const placeholder = card.kind === 'event'
    ? '日程标题，如产品评审'
    : '待办内容，支持 #标签';
  const clearTitle = card.draft.title
    ? '<button class="icon-btn qc-clear-title" type="button" ' +
      `aria-label="清空标题" data-qc-action="clear-title">${CLOSE_ICON}</button>`
    : '';
  const saveMore = !card.editId
    ? '<button class="cmd-quiet outlined" type="button" ' +
      'data-qc-action="save-more">保存并再建</button>'
    : '';
  return `<span class="origin-hint" aria-hidden="true"></span>
    <div class="mini-head">
      <h2 class="sheet-title">${resolveCardTitle(card)}</h2>
    </div>
    <div class="mini-title-row">
      <input id="qc-title" name="title" placeholder="${placeholder}" required
        maxlength="200" aria-label="标题" value="${escapeHtml(card.draft.title)}"
        autocomplete="off">
      ${clearTitle}
      <button class="route-tag-btn ${card.draft.route === '@me' ? 'me' : ''}"
        type="button" data-qc-action="route" ${routeDis}
        aria-expanded="${Boolean(card.routeMenuOpen)}"
        aria-label="切换日程或待办类型">${escapeHtml(label)} ${routeIcon}</button>
    </div>
    ${buildRouteMenuHtml(state, card)}
    ${buildWhenSectionHtml(state, card, ui.nowMs ?? Date.now())}
    ${buildOptionsFooterHtml(card, state)}
    <div class="qc-bottom-bar">
      <button class="cmd-quiet outlined qc-cancel" type="button"
        data-qc-action="close">取消</button>
      ${saveMore}
      <button class="cmd-primary mini qc-save" type="submit" ${dis}>保存</button>
    </div>`;
}
