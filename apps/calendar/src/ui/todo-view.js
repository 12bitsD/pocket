import { addDaysIso, escapeHtml } from '../domain/date-time.js';
import {
  isAgentAssignee,
  isLocalSessionState,
  isRecurringTodo,
  isTodoActive,
  isTodoRetreated,
  normalizeTodoTags,
  todoTimeSortKey
} from '../domain/todo-model.js';
import { buildPermissionAlertHtml } from './settings-device.js';
import { buildAppUpdateBannerHtml } from '../native/update-bridge.js';
import {
  CARET_UP_ICON,
  CHECK_ICON,
  CHEVRON_RIGHT_ICON,
  CLOSE_ICON,
  LOCK_ICON
} from './icons.js';
import { buildItemDetailHtml } from './item-detail.js';
import { buildComposerHtml } from './todo-composer-view.js';
import { sortPlainTodos } from './todo-feedback.js';
import {
  describeSnapshotFreshness,
  isItemQueued
} from './sync-honesty.js';

export { formatComposerWhenSummary } from './todo-composer-view.js';

function buildTodoLeftControl(item, lockedBlocked) {
  const disAttr = lockedBlocked ? 'disabled' : '';
  const id = escapeHtml(item.todo_id);
  const label = escapeHtml(item.text);
  if (isRecurringTodo(item)) {
    const cls = item.enabled ? 'switch-thin' : 'switch-thin off';
    return `<button class="${cls}" type="button" ${disAttr} role="switch" ` +
      `aria-label="启停${label}" aria-checked="${Boolean(item.enabled)}" ` +
      `data-switch-todo="${id}"></button>`;
  }
  const mark = item.done ? CHECK_ICON : '';
  return `<button class="todo-check" type="button" ${disAttr} ` +
    `aria-label="完成${label}" aria-pressed="${Boolean(item.done)}" ` +
    `data-toggle-todo="${id}">${mark}</button>`;
}

function formatTodoDayPrefix(iso, todayIso) {
  if (!iso || iso === todayIso) {
    return '';
  }
  if (iso === addDaysIso(todayIso, 1)) {
    return '明天 ';
  }
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日 `;
}

function buildTodoTimeHtml(item, todayIso) {
  if (item.assignee !== 'none' && item.time_hhmm) {
    const cls = item.assignee === '@me' ? 'alarm' : '';
    const day = item.schedule_kind === 'once'
      ? formatTodoDayPrefix(item.once_date, todayIso)
      : '';
    return `<span class="todo-time ${cls}">` +
      `${escapeHtml(day)}${escapeHtml(item.time_hhmm)}</span>`;
  }
  if (item.assignee === 'none' && item.once_date) {
    const prefix = formatTodoDayPrefix(item.once_date, '').trim() ||
      item.once_date;
    return `<span class="todo-time">截止 ${escapeHtml(prefix)}</span>`;
  }
  return '';
}

function buildTodoRightMeta(item, todayIso) {
  let dotCls = '';
  const failed = item.last_delivery_status === 'FAILED' ||
    item.last_delivery_status === 'EXPIRED';
  if (item.assignee === '@me' || failed) {
    dotCls = 'alarm';
  } else if (item.last_delivery_status === 'COMPLETED') {
    dotCls = 'ok';
  }
  return `<span class="todo-tail">${buildTodoTimeHtml(item, todayIso)}` +
    `<i class="state-dot ${dotCls}" aria-hidden="true"></i></span>`;
}

function buildTodoTitleBadges(item, state) {
  const lock = item.locked
    ? `<i class="todo-lock-icon" aria-label="本机锁">${LOCK_ICON}</i>`
    : '';
  const skip = item.skip_next
    ? '<span class="todo-mini-badge">跳1次</span>'
    : '';
  const boundAgent = isAgentAssignee(item.assignee)
    ? (state.agents || []).find((ag) => ag.agent_id === item.assignee)
    : null;
  const inactive = isAgentAssignee(item.assignee) &&
    (!boundAgent || boundAgent.active === false)
    ? '<span class="todo-mini-badge">已停用</span>'
    : '';
  const sending = item.last_delivery_status === 'DISPATCHING'
    ? '<span class="todo-mini-badge sending">投递中…</span>'
    : '';
  const queued = isItemQueued(state, 'todo', item.todo_id)
    ? '<span class="todo-mini-badge queued">待同步</span>'
    : '';
  return `${lock}${skip}${inactive}${sending}${queued}`;
}

function buildTodoRowHtml(item, ctx) {
  const lockedBlocked = Boolean(item.locked) && !isLocalSessionState(ctx.state);
  const id = escapeHtml(item.todo_id);
  const oneShotDone = !isRecurringTodo(item) && item.done;
  const retreated = isTodoRetreated(item) || oneShotDone;
  const expanded = ctx.expandedKey === `todo:${item.todo_id}`;
  const detail = expanded
    ? `<div class="todo-detail-cell">` +
      `${buildItemDetailHtml('todo', item, ctx.state, ctx.ui)}</div>`
    : '';
  const rowCls = [
    'todo-row', retreated ? 'past' : '', expanded ? 'is-expanded' : ''
  ].filter(Boolean).join(' ');
  return `<article class="${rowCls}" ` +
    `data-item-key="todo:${id}">
    ${buildTodoLeftControl(item, lockedBlocked)}
    <button class="todo-body-btn" type="button" aria-expanded="${expanded}"
      data-toggle-item="todo" data-item-id="${id}">
      <span class="todo-title">${escapeHtml(item.text)}` +
      `${buildTodoTitleBadges(item, ctx.state)}</span>
    </button>
    ${buildTodoRightMeta(item, ctx.state.todayIso)}
    ${detail}
  </article>`;
}

function buildTagFilterBarHtml(todos, activeFilter) {
  const activeItems = todos.filter((item) => isTodoActive(item));
  const counts = new Map();
  for (const item of activeItems) {
    for (const tag of normalizeTodoTags(item.tags)) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  if (counts.size === 0) {
    return '';
  }
  const pills = [
    `<button class="route-pill" type="button" data-filter-tag="" ` +
    `aria-pressed="${!activeFilter}">全部 ${activeItems.length}</button>`
  ];
  for (const [tag, cnt] of counts.entries()) {
    const safe = escapeHtml(tag);
    const isOn = activeFilter === tag;
    const target = isOn ? '' : safe;
    const suffix = isOn ? ` ${CLOSE_ICON}` : '';
    const aria = isOn ? 'aria-label="清除筛选" ' : '';
    pills.push(
      `<button class="route-pill" type="button" ${aria}data-filter-tag="${target}" ` +
      `aria-pressed="${isOn}">#${safe} ${cnt}${suffix}</button>`
    );
  }
  return `<div class="chip-strip tag-filter-bar">${pills.join('')}</div>`;
}

function buildTodoSectionHtml(title, items, ctx) {
  if (items.length === 0) {
    return '';
  }
  const rows = items.map((it) => buildTodoRowHtml(it, ctx)).join('');
  return `<div class="col-head"><span>${title} · ${items.length}</span></div>` +
    `<div class="todo-list">${rows}</div>`;
}

function buildRetreatedSectionHtml(retreated, showDone, ctx) {
  if (retreated.length === 0) {
    return '';
  }
  const rows = showDone
    ? `<div class="todo-list">${retreated
      .map((it) => buildTodoRowHtml(it, ctx))
      .join('')}</div>`
    : '';
  const foldIcon = showDone ? CARET_UP_ICON : CHEVRON_RIGHT_ICON;
  const clearBtn = showDone
    ? '<button class="text-btn danger-link" type="button" ' +
      'data-clear-done>清空已完成与暂停</button>'
    : '';
  return `<button class="done-link" type="button" data-toggle-done ` +
    `aria-expanded="${Boolean(showDone)}">` +
    `<span>已完成或暂停 · ${retreated.length}</span>` +
    `<span class="with-icon">${foldIcon}</span></button>${rows}${clearBtn}`;
}

function buildGroupedTodoRows(todos, ctx) {
  const activeFilter = ctx.uiPrefs?.todoTagFilter || '';
  const filtered = activeFilter
    ? todos.filter((it) => normalizeTodoTags(it.tags).includes(activeFilter))
    : todos;
  const active = filtered.filter((item) => isTodoActive(item));
  const retreated = filtered.filter((item) => !isTodoActive(item));
  const wake = active
    .filter((it) => it.assignee !== 'none')
    .sort((a, b) => todoTimeSortKey(a).localeCompare(todoTimeSortKey(b)));
  const sortMode = ctx.uiPrefs?.todoSort || 'default';
  const plain = sortPlainTodos(
    active.filter((it) => it.assignee === 'none'),
    sortMode
  );
  return `${buildTagFilterBarHtml(todos, activeFilter)}` +
    buildTodoSortBarHtml(sortMode, plain.length) +
    buildTodoSectionHtml('定时唤醒', wake, ctx) +
    buildTodoSectionHtml('待办', plain, ctx) +
    buildRetreatedSectionHtml(retreated, ctx.uiPrefs?.showDone, ctx);
}

function buildTodoSortBarHtml(mode, plainCount) {
  if (plainCount < 3) {
    return '';
  }
  const opts = [['default', '默认'], ['created', '最新'], ['tag', '按标签']];
  const btns = opts.map(([val, label]) => (
    `<button type="button" data-sort-todos="${val}" ` +
    `aria-pressed="${mode === val}">${label}</button>`
  )).join('');
  return `<div class="todo-sort-bar"><span>排序</span>` +
    `<div class="seg-bar compact-seg">${btns}</div></div>`;
}

function buildOfflineBannerHtml(state) {
  const text = describeSnapshotFreshness(state);
  return text ? `<div class="offline-banner" role="status">${text}</div>` : '';
}

export function renderTodoView(state, composerState, uiPrefs, ui) {
  const composer = composerState || {
    target: '@me',
    time: '07:30',
    schedule: '今天',
    date: state.todayIso,
    weeklyDow: 5,
    text: '',
    expanded: false
  };
  const emptyHtml = '<div class="empty unboxed">暂无待办或唤醒任务<br>' +
    '<span class="row-meta">' +
    '输入「写周报 @agent 明天 18:00」或「早起 @me 07:30 #生活」</span></div>';
  const ctx = { state, uiPrefs, expandedKey: ui?.expandedItemKey || '', ui };
  const listSection = state.todos.length > 0
    ? buildGroupedTodoRows(state.todos, ctx)
    : emptyHtml;
  return `<div class="foreground-stack todo-stack">
    ${buildAppUpdateBannerHtml(state)}
    ${buildOfflineBannerHtml(state)}
    ${buildComposerHtml(state, composer, uiPrefs)}
    ${buildPermissionAlertHtml(state.nativePermissions)}
    ${listSection}
  </div>`;
}
