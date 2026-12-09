import { escapeHtml } from '../domain/date-time.js';
import { isRecurringTodo } from '../domain/todo-model.js';
import { shouldAcceptLongPressTarget } from './gesture-actions.js';

const LONG_PRESS_MS = 480;

export function buildCreateActionSheetHtml() {
  const opts = [
    ['event', '新建日程', '带起止时间与提醒'],
    ['@me', '直接新建 @me 闹钟', '本机准点响铃'],
    ['none', '直接新建普通待办', '不设时间，仅记录']
  ];
  return `<div class="action-sheet-grid">${opts.map(([val, title, sub]) => (
    `<button class="action-sheet-item" type="button" data-sheet-create="${val}">` +
    `<span class="row-title">${title}</span>` +
    `<span class="row-meta">${sub}</span></button>`
  )).join('')}</div>`;
}

function canPostponeItem(kind, item) {
  if (kind === 'event') {
    return true;
  }
  return item.assignee !== 'none' && Boolean(item.time_hhmm) &&
    !isRecurringTodo(item);
}

export function buildRowActionSheetHtml(kind, item) {
  const id = kind === 'event' ? item.event_id : item.todo_id;
  const title = escapeHtml(item.title || item.text || '');
  const safeId = escapeHtml(id);
  const convert = kind === 'event'
    ? `<button class="action-sheet-item" type="button" ` +
      `data-sheet-to-todo="${safeId}"><span class="row-title">转为待办</span>` +
      `<span class="row-meta">保留标题，移入待办列表</span></button>`
    : '';
  const postpone = canPostponeItem(kind, item)
    ? `<button class="action-sheet-item" type="button"
      data-sheet-postpone="${kind}:${safeId}">
      <span class="row-title">推迟 1 小时</span>
      <span class="row-meta">保持原时长向后顺延</span></button>`
    : '';
  return `<div class="action-sheet-grid">
    <button class="action-sheet-item" type="button" data-sheet-copy="${title}">
      <span class="row-title">复制干净标题</span>
      <span class="row-meta">不含 @me 与时间内部串</span>
    </button>
    ${postpone}
    ${convert}
  </div>`;
}

export function resolveTrackpadMonthDelta(deltaX, deltaY) {
  const horiz = Math.abs(deltaX) > 40 &&
    Math.abs(deltaX) > Math.abs(deltaY) * 1.5;
  return horiz ? Math.sign(deltaX) : 0;
}

export function shouldCollapseComposerOnScroll(top, lastTop, pickerOpen) {
  return Boolean(pickerOpen) && Math.abs(top - lastTop) > 24;
}

export function bindLongPress(root, selector, onLongPress) {
  let timer = null;
  let fired = false;
  let origin = null;
  const clear = () => {
    clearTimeout(timer);
    timer = null;
  };
  root.addEventListener('pointerdown', (ev) => {
    const target = ev.target?.closest?.(selector);
    if (!target || ev.button > 0 || !shouldAcceptLongPressTarget(ev.target)) {
      return;
    }
    clear();
    fired = false;
    origin = { x: ev.clientX, y: ev.clientY };
    timer = setTimeout(() => {
      fired = true;
      onLongPress(target, ev);
    }, LONG_PRESS_MS);
  });
  root.addEventListener('pointermove', (ev) => {
    if (origin && (Math.abs(ev.clientX - origin.x) > 10 ||
        Math.abs(ev.clientY - origin.y) > 10)) {
      clear();
    }
  }, true);
  root.addEventListener('pointerup', () => {
    clear();
    origin = null;
  }, true);
  root.addEventListener('pointercancel', () => {
    clear();
    origin = null;
    fired = false;
  }, true);
  root.addEventListener('click', (ev) => {
    if (fired) {
      fired = false;
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
  return clear;
}
