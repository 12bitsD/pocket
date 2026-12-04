import { DOW_LABELS, escapeHtml } from '../domain/date-time.js';
import {
  TODO_SCHEDULES,
  isAgentAssignee,
  isLocalSessionState,
  isRecurringTodo,
  isTodoActive,
  isTodoRetreated,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { buildAppUpdateBannerHtml } from '../native/update-bridge.js';
import {
  ARROW_RIGHT_ICON,
  CARET_DOWN_ICON,
  CARET_UP_ICON,
  CHECK_ICON,
  CHEVRON_RIGHT_ICON,
  LOCK_ICON,
  PLUS_ICON
} from './icons.js';
import { buildItemDetailHtml } from './item-detail.js';
import { buildDateFieldHtml, buildTimeFieldHtml } from './pickers.js';

const MONDAY_FIRST_DOWS = Object.freeze([1, 2, 3, 4, 5, 6, 0]);

function buildQuickDowChips(weeklyDow) {
  const btns = MONDAY_FIRST_DOWS.map((dow) => (
    `<button class="tray-btn" type="button" data-quick-dow="${dow}" ` +
    `aria-pressed="${dow === Number(weeklyDow)}">` +
    `${DOW_LABELS[dow].slice(-1)}</button>`
  )).join('');
  return `<div class="tray-grid cols-7">${btns}</div>`;
}

export function formatComposerWhenSummary(composer) {
  let sched = composer.schedule || '今天';
  if (sched === '每周') {
    sched = `每${DOW_LABELS[Number(composer.weeklyDow ?? 5)] || '周五'}`;
  } else if (sched === '指定日期' && composer.date) {
    sched = composer.date.slice(5);
  }
  return `${sched} ${composer.time}`;
}

function buildComposerWhenPanelHtml(composer) {
  if (composer.target === 'none' || !composer.whenOpen) {
    return '';
  }
  const schedPills = TODO_SCHEDULES.map((label) => (
    `<button class="tray-btn" type="button" ` +
    `data-quick-schedule="${label}" ` +
    `aria-pressed="${label === composer.schedule}">${label}</button>`
  )).join('');
  let extra = '';
  if (composer.schedule === '指定日期') {
    extra = buildDateFieldHtml({
      id: 'quick-date',
      name: 'quickDate',
      value: composer.date,
      ariaLabel: '指定日期'
    });
  } else if (composer.schedule === '每周') {
    extra = buildQuickDowChips(composer.weeklyDow);
  }
  const timeField = buildTimeFieldHtml({
    id: 'quick-time',
    name: 'quickTime',
    value: composer.time,
    ariaLabel: '触发时间',
    compact: true
  });
  return `<div class="composer-when">
    <div class="tray-grid cols-3">${schedPills}</div>
    ${extra}
    ${timeField}
  </div>`;
}

function buildAgentRouteMenuHtml(state, composer, agentMenuOpen) {
  const activeAgents = state.agents.filter((ag) => ag.active !== false);
  const isAgent = isAgentAssignee(composer.target);
  const agentLabel = isAgent ? escapeHtml(composer.target) : '@agent';
  const menu = !agentMenuOpen || activeAgents.length === 0
    ? ''
    : `<div class="agent-route-menu">${activeAgents.map((ag) => (
      `<button type="button" data-quick-target="${escapeHtml(ag.agent_id)}">` +
      `${escapeHtml(ag.agent_id)}</button>`
    )).join('')}</div>`;
  return `<div class="agent-route-wrap">
    <button class="route-seg-btn with-icon ${isAgent ? 'on' : ''}" ` +
    `type="button" data-agent-route ` +
    `aria-expanded="${Boolean(agentMenuOpen)}">` +
    `${agentLabel} ${CARET_DOWN_ICON}</button>${menu}</div>`;
}

function buildComposerBarHtml(state, composer, expanded, agentMenuOpen) {
  if (!expanded) {
    return '';
  }
  const whenToggle = composer.target === 'none'
    ? ''
    : `<button class="when-summary-btn" type="button" ` +
      `data-toggle-composer-when ` +
      `aria-expanded="${Boolean(composer.whenOpen)}">` +
      `<span data-composer-when-text>` +
      `${escapeHtml(formatComposerWhenSummary(composer))}</span>` +
      `<i class="when-caret" aria-hidden="true">${CARET_DOWN_ICON}</i></button>`;
  const noneCls = composer.target === 'none' ? 'on' : '';
  const meCls = composer.target === '@me' ? 'on' : '';
  const agentMenu = buildAgentRouteMenuHtml(state, composer, agentMenuOpen);
  return `<div class="composer-bar">
    <div class="route-seg">
      <button class="route-seg-btn ${noneCls}" type="button"
        data-quick-target="none">仅待办</button>
      <button class="route-seg-btn ${meCls}" type="button"
        data-quick-target="@me">@me</button>
      ${agentMenu}
    </div>
    ${whenToggle}
  </div>`;
}

function buildComposerHtml(state, composer, uiPrefs) {
  const expanded = Boolean(
    composer.expanded || composer.text || composer.whenOpen
  );
  const submitBtn = expanded
    ? '<button class="cmd-primary mini" type="submit">添加</button>'
    : '';
  return `<form class="composer-card ${expanded ? '' : 'collapsed'}" ` +
    'id="quick-todo-form">' +
    `<div class="composer-top">
      <span class="composer-plus" aria-hidden="true">${PLUS_ICON}</span>
      <input class="composer-input" id="quick-todo-input" enterkeyhint="done"
        placeholder="写待办，@me 07:30 或 #工作…"
        value="${escapeHtml(composer.text)}" autocomplete="off" required>
      ${submitBtn}
    </div>
    ${buildComposerBarHtml(state, composer, expanded, uiPrefs?.agentMenuOpen)}
    ${buildComposerWhenPanelHtml(composer)}
  </form>`;
}

function buildPermissionAlertHtml(perms) {
  if (!perms) {
    return '';
  }
  const missing = !perms.exactAlarm || !perms.notifications ||
    !perms.fullScreenIntent;
  if (!missing) {
    return '';
  }
  return `<div class="perm-alert-bar" role="status">
    <span>闹钟权限未就绪，可能无法准点响铃</span>
    <button class="cmd-quiet outlined mini with-icon" type="button"
      data-open-settings>去开启 ${ARROW_RIGHT_ICON}</button>
  </div>`;
}

function buildTodoLeftControl(item, lockedBlocked) {
  const disAttr = lockedBlocked ? 'disabled' : '';
  const id = escapeHtml(item.todo_id);
  const label = escapeHtml(item.text);
  if (isRecurringTodo(item)) {
    const cls = item.enabled ? 'switch-thin' : 'switch-thin off';
    return `<button class="${cls}" type="button" ${disAttr} ` +
      `aria-label="启停${label}" aria-pressed="${Boolean(item.enabled)}" ` +
      `data-switch-todo="${id}"></button>`;
  }
  const mark = item.done ? CHECK_ICON : '';
  return `<button class="todo-check" type="button" ${disAttr} ` +
    `aria-label="完成${label}" aria-pressed="${Boolean(item.done)}" ` +
    `data-toggle-todo="${id}">${mark}</button>`;
}

function buildTodoTimeHtml(item) {
  if (item.assignee !== 'none' && item.time_hhmm) {
    const cls = item.assignee === '@me' ? 'alarm' : '';
    return `<span class="todo-time ${cls}">` +
      `${escapeHtml(item.time_hhmm)}</span>`;
  }
  if (item.assignee === 'none' && item.once_date) {
    return `<span class="todo-time">${escapeHtml(item.once_date.slice(5))}</span>`;
  }
  return '';
}

function buildTodoRightMeta(item) {
  let dotCls = '';
  const failed = item.last_delivery_status === 'FAILED' ||
    item.last_delivery_status === 'EXPIRED';
  if (item.assignee === '@me' || failed) {
    dotCls = 'alarm';
  } else if (item.last_delivery_status === 'COMPLETED') {
    dotCls = 'ok';
  }
  return `<span class="todo-tail">${buildTodoTimeHtml(item)}` +
    `<i class="state-dot ${dotCls}" aria-hidden="true"></i></span>`;
}

function buildTodoTitleBadges(item) {
  const lock = item.locked
    ? `<i class="todo-lock-icon" aria-label="本机锁">${LOCK_ICON}</i>`
    : '';
  const skip = item.skip_next
    ? '<span class="todo-mini-badge">跳1次</span>'
    : '';
  return `${lock}${skip}`;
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
  return `<article class="todo-row ${retreated ? 'past' : ''}">
    ${buildTodoLeftControl(item, lockedBlocked)}
    <button class="todo-body-btn" type="button" aria-expanded="${expanded}"
      data-toggle-item="todo" data-item-id="${id}">
      <span class="todo-title">${escapeHtml(item.text)}` +
      `${buildTodoTitleBadges(item)}</span>
    </button>
    ${buildTodoRightMeta(item)}
    ${detail}
  </article>`;
}

function buildTagFilterBarHtml(todos, activeFilter) {
  const counts = new Map();
  for (const item of todos) {
    for (const tag of normalizeTodoTags(item.tags)) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  if (counts.size === 0) {
    return '';
  }
  const pills = [
    `<button class="route-pill" type="button" data-filter-tag="" ` +
    `aria-pressed="${!activeFilter}">全部 ${todos.length}</button>`
  ];
  for (const [tag, cnt] of counts.entries()) {
    const safe = escapeHtml(tag);
    pills.push(
      `<button class="route-pill" type="button" data-filter-tag="${safe}" ` +
      `aria-pressed="${activeFilter === tag}">#${safe} ${cnt}</button>`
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
  const wake = active.filter((it) => it.assignee !== 'none');
  const plain = active.filter((it) => it.assignee === 'none');
  return `${buildTagFilterBarHtml(todos, activeFilter)}` +
    buildTodoSectionHtml('唤醒', wake, ctx) +
    buildTodoSectionHtml('待办', plain, ctx) +
    buildRetreatedSectionHtml(retreated, ctx.uiPrefs?.showDone, ctx);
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
  const emptyHtml = '<div class="empty">暂无待办或唤醒任务<br>' +
    '<span class="row-meta">' +
    '在上方输入事项，支持 @me 07:30 或 #工作</span></div>';
  const ctx = { state, uiPrefs, expandedKey: ui?.expandedItemKey || '', ui };
  const listSection = state.todos.length > 0
    ? buildGroupedTodoRows(state.todos, ctx)
    : emptyHtml;
  return `<div class="foreground-stack">
    ${buildAppUpdateBannerHtml(state)}
    ${buildComposerHtml(state, composer, uiPrefs)}
    ${buildPermissionAlertHtml(state.nativePermissions)}
    ${listSection}
  </div>`;
}
