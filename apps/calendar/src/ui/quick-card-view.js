import {
  DOW_LABELS,
  addDaysIso,
  escapeHtml,
  formatDurationLabel
} from '../domain/date-time.js';
import {
  TODO_SCHEDULES,
  isLocalSessionState,
  normalizeTodoTags
} from '../domain/todo-model.js';
import {
  CARET_DOWN_ICON,
  CARET_UP_ICON,
  CHEVRON_RIGHT_ICON
} from './icons.js';
import { buildDatePanelHtml, buildTimeWheelHtml } from './picker-views.js';

export { formatDurationLabel };

const REMINDER_LABELS = Object.freeze({
  none: '不提醒',
  notify: '通知 -10m',
  alarm: '本机响铃'
});

function formatReminderSummary(draft) {
  if (draft.reminder === 'notify') {
    return `通知 -${draft.reminderOffset ?? 10}m`;
  }
  return REMINDER_LABELS[draft.reminder] || '不提醒';
}

function reminderOptionLabel(key, draft) {
  const custom = key === 'notify' &&
    draft.reminder === 'notify' &&
    (draft.reminderOffset ?? 10) !== 10;
  return custom ? '重置 -10m' : REMINDER_LABELS[key];
}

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
  if (!card.routeMenuOpen) {
    return '';
  }
  const pairs = [];
  if (!card.editId) {
    pairs.push(['event', '日程']);
  }
  pairs.push(['@me', '@me 响铃'], ['none', '仅待办']);
  for (const ag of state.agents.filter((a) => a.active !== false)) {
    pairs.push([ag.agent_id, ag.agent_id]);
  }
  const items = pairs.map(([val, label]) => (
    `<button type="button" data-qc-route="${escapeHtml(val)}">` +
    `${escapeHtml(label)}</button>`
  )).join('');
  return `<div class="qc-menu">${items}</div>`;
}

const TIME_CHIP_PRESETS = Object.freeze(['09:00', '14:00', '18:00']);
const DURATION_CHIPS = Object.freeze([
  [30, '+30m'],
  [60, '+1h'],
  [120, '+2h'],
  [180, '+3h']
]);

function buildFineStepHtml() {
  return `<button class="step-chip" type="button" title="减 1 分钟"
    data-pick-min-step="-1" data-picker-target="qc-time">−1m</button>
  <button class="step-chip" type="button" title="加 1 分钟"
    data-pick-min-step="1" data-picker-target="qc-time">+1m</button>`;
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

function buildTimePanelSectionHtml(card) {
  if (!card.timeOpen) {
    return '';
  }
  const isEvent = card.draft.route === 'event';
  const isEnd = isEvent && card.timeTarget === 'end';
  const activeVal = isEnd ? card.draft.end : card.draft.start;
  const head = isEvent
    ? buildEventTimeHeadHtml(card.draft, card.timeTarget)
    : buildSingleTimeHeadHtml(card.draft);
  const durChips = DURATION_CHIPS.map(([mins, label]) => (
    `<button class="picker-preset-btn" type="button" ` +
    `data-qc-dur="${mins}">${label}</button>`
  )).join('');
  const wheel = buildTimeWheelHtml('qc-time', activeVal, {
    stepAttr: isEnd ? 'data-qc-end-step' : 'data-qc-step',
    presets: isEnd ? [] : TIME_CHIP_PRESETS,
    extraChipsHtml: isEnd ? durChips : ''
  });
  return `<div class="qc-time-panel" data-wheel-slot="qc-time">
    <div class="qc-time-head">
      ${head}
      <div class="inline-actions">
        ${buildFineStepHtml()}
        <button class="text-btn qc-done" type="button"
          data-qc-action="time-done">完成</button>
      </div>
    </div>
    ${wheel}
  </div>`;
}

function buildDateChipsHtml(draft, todayIso) {
  const chips = [['0', '今天'], ['1', '明天'], ['2', '后天']].map(([off, label]) => {
    const active = draft.date === addDaysIso(todayIso, Number(off));
    return `<button type="button" class="${active ? 'on' : ''}" ` +
      `data-qc-date="${off}">${label}</button>`;
  }).join('');
  const clear = draft.route === 'none' && draft.date
    ? '<button type="button" data-qc-action="clear-date">清除</button>'
    : '';
  return `<div class="mini-days">${chips}` +
    `<button type="button" data-qc-action="calendar">选日期</button>${clear}</div>`;
}

export function formatWhenRowParts(draft, todayIso) {
  const dateLabel = escapeHtml(formatDateChipLabel(draft.date, todayIso));
  if (draft.route === 'event') {
    return {
      mainHtml:
        `${dateLabel} · ${escapeHtml(draft.start)}` +
        `<span class="sep">–</span>${escapeHtml(draft.end)}`,
      durText: formatDurationLabel(draft.start, draft.end)
    };
  }
  return {
    mainHtml: `${dateLabel} · ${escapeHtml(draft.start)}`,
    durText: '准点'
  };
}

function buildWhenSectionHtml(state, card) {
  const draft = card.draft;
  if (draft.route === 'none') {
    const dateLabel = formatDateChipLabel(draft.date, state.todayIso);
    const cal = card.calendarOpen
      ? buildDatePanelHtml('qc-date', draft.date, state.todayIso, null)
      : '';
    return `<button class="mini-when-row" type="button" data-qc-action="time">
      <span class="mini-when-main">${escapeHtml(dateLabel)} · 无时间</span>` +
      '<span class="mini-dur">仅待办</span>' +
    `</button>
    ${buildDateChipsHtml(draft, state.todayIso)}
    ${cal}`;
  }
  const parts = formatWhenRowParts(draft, state.todayIso);
  const cal = card.calendarOpen
    ? buildDatePanelHtml('qc-date', draft.date, state.todayIso, null)
    : '';
  const durIcon = draft.route === 'event' ? CARET_DOWN_ICON : '';
  return `<button class="mini-when-row" type="button" data-qc-action="time">
      <span class="mini-when-main" data-qc-when-main>${parts.mainHtml}</span>` +
      `<span class="mini-dur"><span data-qc-when-dur>${parts.durText}</span>` +
      `${durIcon}</span>
    </button>
    ${buildTimePanelSectionHtml(card)}
    ${buildDateChipsHtml(draft, state.todayIso)}
    ${cal}`;
}

function buildEventMoreHtml(draft) {
  const rem = Object.keys(REMINDER_LABELS).map((val) => (
    `<button type="button" class="${draft.reminder === val ? 'on' : ''}" ` +
    `data-qc-reminder="${val}">${reminderOptionLabel(val, draft)}</button>`
  )).join('');
  const reps = ['不重复', '每天', '工作日'].map((label) => (
    `<button type="button" class="${draft.repeat === label ? 'on' : ''}" ` +
    `data-qc-repeat="${label}">${label}</button>`
  )).join('');
  return `<div class="qc-more">
    <div class="seg-tray">${rem}</div>
    <div class="seg-tray">${reps}</div>
    <input class="composer-input" name="location" placeholder="地点（选填）"
      value="${escapeHtml(draft.location)}" autocomplete="off">
  </div>`;
}

function buildTodoMoreHtml(draft, state) {
  if (draft.route === 'none') {
    const tagVal = escapeHtml(normalizeTodoTags(draft.tags).join(' '));
    return `<div class="qc-more">
      <input class="composer-input" id="qc-tags" name="tags"
        placeholder="#标签（空格分隔，选填）" value="${tagVal}" autocomplete="off">
    </div>`;
  }
  const reps = TODO_SCHEDULES.map((label) => (
    `<button type="button" class="${draft.repeat === label ? 'on' : ''}" ` +
    `data-qc-repeat="${label}">${label}</button>`
  )).join('');
  const dows = draft.repeat === '每周'
    ? `<div class="tray-grid cols-7">${DOW_LABELS.map((name, idx) => (
      `<button class="tray-btn" type="button" data-qc-dow="${idx}" ` +
      `aria-pressed="${idx === Number(draft.weeklyDow)}">${name.slice(-1)}</button>`
    )).join('')}</div>`
    : '';
  const lockAttrs = [draft.locked ? 'checked' : '',
    isLocalSessionState(state) ? '' : 'disabled'].filter(Boolean).join(' ');
  const lock = draft.route === '@me'
    ? `<label class="lock-toggle-row"><span>本机锁 <em>仅手机本机可改</em></span>` +
      `<input type="checkbox" id="qc-locked" name="locked" ${lockAttrs}></label>`
    : '';
  const tagVal = escapeHtml(normalizeTodoTags(draft.tags).join(' '));
  return `<div class="qc-more">
    <div class="seg-tray">${reps}</div>
    ${dows}
    <input class="composer-input" id="qc-tags" name="tags"
      placeholder="#标签（空格分隔，选填）" value="${tagVal}" autocomplete="off">
    ${lock}
  </div>`;
}

function buildRouteSummary(draft) {
  if (draft.route === 'event') {
    return `${formatReminderSummary(draft)} · ${draft.repeat}`;
  }
  if (draft.route === 'none') {
    return '仅待办 · 不设唤醒';
  }
  return `${draft.repeat}${draft.locked ? ' · 本机锁' : ''}`;
}

function buildOptionsFooterHtml(card, state) {
  const draft = card.draft;
  const summary = buildRouteSummary(draft);
  let more = '';
  if (card.moreOpen) {
    more = draft.route === 'event'
      ? buildEventMoreHtml(draft)
      : buildTodoMoreHtml(draft, state);
  }
  const moreLabel = card.moreOpen
    ? `收起 ${CARET_UP_ICON}`
    : `更多 ${CHEVRON_RIGHT_ICON}`;
  return `<div class="mini-foot">
      <button type="button" data-qc-action="more">` +
      `${escapeHtml(summary)} ${CHEVRON_RIGHT_ICON}</button>
      <button type="button" data-qc-action="more" class="mini-more">` +
      `${moreLabel}</button>
    </div>${more}`;
}

export function buildQuickCardHtml(ui) {
  const card = ui.quickCard;
  if (!card) {
    return '';
  }
  const state = ui.store.getState();
  const label = resolveRouteLabel(card.draft.route, state);
  return `<span class="origin-hint" aria-hidden="true"></span>
    <div class="mini-head">
      <span class="sheet-title">${resolveCardTitle(card)}</span>
      <button class="cmd-primary mini qc-save" type="submit">保存</button>
    </div>
    <div class="mini-title-row">
      <input id="qc-title" name="title" placeholder="要做什么？" required
        value="${escapeHtml(card.draft.title)}" autocomplete="off">
      <button class="route-tag-btn ${card.draft.route === '@me' ? 'me' : ''}"
        type="button" data-qc-action="route">` +
      `${escapeHtml(label)} ${CARET_DOWN_ICON}</button>
    </div>
    ${buildRouteMenuHtml(state, card)}
    ${buildWhenSectionHtml(state, card)}
    ${buildOptionsFooterHtml(card, state)}`;
}
