import { DOW_LABELS, escapeHtml } from '../domain/date-time.js';
import {
  TODO_SCHEDULES,
  isAgentAssignee,
  validateComposerDraft
} from '../domain/todo-model.js';
import { CARET_DOWN_ICON, CLOSE_ICON, PLUS_ICON } from './icons.js';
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
  if (activeAgents.length === 0) {
    return '<button class="route-seg-btn" type="button" ' +
      'data-open-agent>@agent</button>';
  }
  const isAgent = isAgentAssignee(composer.target);
  const agentLabel = isAgent ? escapeHtml(composer.target) : '@agent';
  const open = Boolean(agentMenuOpen) && activeAgents.length > 0;
  const menu = !open
    ? ''
    : `<div class="agent-route-menu" role="listbox" aria-label="选择 Agent">` +
      activeAgents.map((ag) => (
        `<button type="button" role="option" ` +
        `aria-selected="${composer.target === ag.agent_id}" ` +
        `data-quick-target="${escapeHtml(ag.agent_id)}">` +
        `${escapeHtml(ag.agent_id)}</button>`
      )).join('') + '</div>';
  return `<div class="agent-route-wrap">
    <button class="route-seg-btn with-icon ${isAgent ? 'on' : ''}" ` +
    `type="button" data-agent-route aria-haspopup="listbox" ` +
    `aria-expanded="${open}">` +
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

function resolveComposerError(state, composer) {
  if (!String(composer.text || '').trim()) {
    return '';
  }
  const now = new Date();
  const nowHhmm = `${String(now.getHours()).padStart(2, '0')}:` +
    String(now.getMinutes()).padStart(2, '0');
  return validateComposerDraft(composer.text, composer, {
    agents: state.agents || [],
    todayIso: state.todayIso,
    nowHhmm
  });
}

export function buildComposerHtml(state, composer, uiPrefs) {
  const expanded = Boolean(
    composer.expanded || composer.text || composer.whenOpen
  );
  const error = expanded ? resolveComposerError(state, composer) : '';
  const dis = error ? 'disabled' : '';
  const clearBtn = composer.text
    ? '<button class="icon-btn composer-clear" type="button" ' +
      'aria-label="清空输入" data-clear-composer>' + CLOSE_ICON + '</button>'
    : '';
  const submitBtn = expanded
    ? `<button class="cmd-primary mini" type="submit" ${dis}>添加</button>`
    : '';
  const hint = error
    ? `<div class="composer-hint" role="status">${escapeHtml(error)}</div>`
    : '';
  return `<form class="composer-card ${expanded ? '' : 'collapsed'}" ` +
    'id="quick-todo-form" novalidate>' +
    `<div class="composer-top">
      <span class="composer-plus" aria-hidden="true">${PLUS_ICON}</span>
      <input class="composer-input" id="quick-todo-input" enterkeyhint="done"
        aria-label="新建待办，支持 @me 07:30 或 #标签"
        aria-invalid="${Boolean(error)}"
        placeholder="写待办，@me 07:30 或 #标签"
        value="${escapeHtml(composer.text)}" autocomplete="off" required>
      ${clearBtn}
      ${submitBtn}
    </div>
    ${hint}
    ${buildComposerBarHtml(state, composer, expanded, uiPrefs?.agentMenuOpen)}
    ${buildComposerWhenPanelHtml(composer)}
  </form>`;
}
