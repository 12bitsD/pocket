import { DOW_LABELS, escapeHtml } from '../domain/date-time.js';
import {
  TODO_SCHEDULES,
  isLocalSessionState,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { CARET_UP_ICON, CHEVRON_RIGHT_ICON } from './icons.js';
import { resolveRouteSummaryText } from './micro-copy.js';

const MONDAY_FIRST_DOWS = Object.freeze([1, 2, 3, 4, 5, 6, 0]);
const EVENT_REPEATS = Object.freeze(['不重复', '每天', '工作日', '每周']);
const NOTIFY_OFFSETS = Object.freeze([
  Object.freeze([0, '准点']),
  Object.freeze([5, '提前5分']),
  Object.freeze([10, '提前10分']),
  Object.freeze([30, '提前30分']),
  Object.freeze([60, '提前1小时'])
]);

export function formatReminderSummary(draft) {
  const offset = draft.reminderOffset ?? 10;
  if (draft.reminder === 'notify') {
    return offset > 0 ? `提前 ${offset} 分钟通知` : '准点通知';
  }
  if (draft.reminder === 'alarm') {
    return offset > 0 ? `提前 ${offset} 分钟响铃` : '准点响铃';
  }
  return '不提醒';
}

function buildNotifyOffsetsHtml(draft) {
  if (draft.reminder !== 'notify') {
    return '';
  }
  const cur = draft.reminderOffset ?? 10;
  const known = NOTIFY_OFFSETS.some(([mins]) => mins === cur);
  const custom = known
    ? ''
    : `<button type="button" class="on" data-qc-reminder-offset="${cur}">` +
      `提前${cur}分</button>`;
  const chips = NOTIFY_OFFSETS.map(([mins, label]) => (
    `<button type="button" class="${cur === mins ? 'on' : ''}" ` +
    `data-qc-reminder-offset="${mins}">${label}</button>`
  )).join('');
  return `<div class="seg-tray">${custom}${chips}</div>`;
}

function buildWeeklyDowHtml(draft, attr) {
  if (draft.repeat !== '每周') {
    return '';
  }
  const btns = MONDAY_FIRST_DOWS.map((dow) => (
    `<button class="tray-btn" type="button" ${attr}="${dow}" ` +
    `aria-pressed="${dow === Number(draft.weeklyDow)}">` +
    `${DOW_LABELS[dow].slice(-1)}</button>`
  )).join('');
  return `<div class="tray-grid cols-7">${btns}</div>`;
}

function buildRepeatTrayHtml(draft, options) {
  const reps = options.map((label) => (
    `<button type="button" class="${draft.repeat === label ? 'on' : ''}" ` +
    `data-qc-repeat="${label}">${label}</button>`
  )).join('');
  return `<div class="seg-tray">${reps}</div>`;
}

function buildEventMoreHtml(draft) {
  const rem = [['none', '不提醒'], ['notify', '通知'], ['alarm', '响铃']]
    .map(([val, label]) => (
      `<button type="button" class="${draft.reminder === val ? 'on' : ''}" ` +
      `data-qc-reminder="${val}">${label}</button>`
    )).join('');
  return `<div class="qc-more">
    <input class="composer-input" name="location" placeholder="地点（选填）"
      aria-label="地点" value="${escapeHtml(draft.location)}" autocomplete="off">
    <textarea class="composer-input qc-notes" name="notes" rows="2"
      aria-label="备注" placeholder="备注（选填，支持多行）">${escapeHtml(draft.notes || '')}</textarea>
    <div class="seg-tray">${rem}</div>
    ${buildNotifyOffsetsHtml(draft)}
    ${buildRepeatTrayHtml(draft, EVENT_REPEATS)}
    ${buildWeeklyDowHtml(draft, 'data-qc-dow')}
    <div class="inline-actions">
      <button class="ghost-chip" type="button" data-find-slot>查找当日空档</button>
    </div>
  </div>`;
}

function buildPlainTodoMoreHtml(draft) {
  const tagVal = escapeHtml(normalizeTodoTags(draft.tags).join(' '));
  return `<div class="qc-more">
    <input class="composer-input" id="qc-tags" name="tags"
      aria-label="标签" placeholder="#标签（空格分隔，选填）"
      value="${tagVal}" autocomplete="off">
  </div>`;
}

function buildLockRowHtml(draft, state) {
  if (draft.route !== '@me') {
    return '';
  }
  const canLock = isLocalSessionState(state);
  const dis = canLock ? '' : 'disabled';
  const cls = draft.locked ? 'switch-thin' : 'switch-thin off';
  return `<div class="lock-toggle-row">
    <span>本机锁 <em>${canLock ? '仅手机本机可改' : '云端模式不可开启'}</em></span>
    <button class="${cls}" type="button" ${dis} role="switch"
      aria-label="本机锁" aria-checked="${Boolean(draft.locked)}"
      data-qc-action="toggle-lock"></button>
  </div>`;
}

function buildTodoMoreHtml(draft, state) {
  if (draft.route === 'none') {
    return buildPlainTodoMoreHtml(draft);
  }
  const tagVal = escapeHtml(normalizeTodoTags(draft.tags).join(' '));
  return `<div class="qc-more">
    <input class="composer-input" id="qc-tags" name="tags"
      aria-label="标签" placeholder="#标签（空格分隔，选填）"
      value="${tagVal}" autocomplete="off">
    ${buildRepeatTrayHtml(draft, TODO_SCHEDULES)}
    ${buildWeeklyDowHtml(draft, 'data-qc-dow')}
    ${buildLockRowHtml(draft, state)}
  </div>`;
}

function buildRouteSummary(draft) {
  if (draft.route === 'event') {
    return `${formatReminderSummary(draft)} · ${resolveRouteSummaryText(draft)}`;
  }
  return resolveRouteSummaryText(draft);
}

export function buildOptionsFooterHtml(card, state) {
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
      <button type="button" data-qc-action="more" aria-expanded="${card.moreOpen}">` +
      `${escapeHtml(summary)}</button>
      <button type="button" data-qc-action="more" class="mini-more" ` +
      `aria-expanded="${card.moreOpen}" aria-label="更多设置">` +
      `${moreLabel}</button>
    </div>${more}`;
}
