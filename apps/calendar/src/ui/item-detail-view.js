import {
  describeAlarmStatus,
  formatRepeatLabel
} from '../domain/calendar-model.js';
import {
  DOW_LABELS,
  escapeHtml,
  isoWeekday,
  localDateTimeMs,
  pad2
} from '../domain/date-time.js';
import {
  isLocalSessionState,
  isRecurringTodo,
  isTodoActive,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { describeTodoStatus } from '../domain/todo-presenters.js';
import { buildInlineEditorHtml } from './inline-editors.js';
import { findAdjacentEvents } from './power-actions.js';

function formatEventReminder(ev) {
  const offset = ev.reminder_offset_minutes ?? 10;
  if (ev.reminder_policy === 'alarm') {
    return offset > 0 ? `提前 ${offset} 分钟响铃` : '准点响铃';
  }
  if (ev.reminder_policy === 'notify') {
    return offset > 0 ? `提前 ${offset} 分钟通知` : '准点提醒';
  }
  return '不提醒';
}

function describeEventRepeat(ev) {
  if (ev.repeat_rule === 'weekly' && ev.event_date) {
    return `每${DOW_LABELS[isoWeekday(ev.event_date)] || '周'}`;
  }
  return formatRepeatLabel(ev.repeat_rule);
}

function buildAdjacentLine(state, ev) {
  const adj = findAdjacentEvents(state, ev);
  if (!adj.prev && !adj.next) {
    return '';
  }
  const prevTxt = adj.prev ? `上一场 ${adj.prev.start_hhmm}` : '前面空闲';
  const nextTxt = adj.next ? `下一场 ${adj.next.start_hhmm}` : '后面空闲';
  return `${prevTxt} · ${nextTxt}`;
}

function findConflictingEvent(state, ev) {
  const pool = [...(state.todayEvents || []), ...(state.monthEvents || [])];
  return pool.find((other) => (
    other.event_id !== ev.event_id &&
    other.instance_date === ev.instance_date &&
    ev.start_hhmm < other.end_hhmm &&
    other.start_hhmm < ev.end_hhmm
  ));
}

function describeConflictLine(state, ev) {
  if (!ev.has_conflict) {
    return '';
  }
  const other = findConflictingEvent(state, ev);
  if (!other) {
    return '与其他日程时间重叠';
  }
  const title = String(other.title || '').trim() || '（无标题日程）';
  return `与 ${other.start_hhmm} ${title} 重叠`;
}

function isDetailEventEnded(ev, state, nowMs) {
  if (!ev.all_day && ev.instance_date && ev.end_hhmm) {
    const todayIso = state.todayIso;
    if (ev.instance_date < todayIso) {
      return true;
    }
    if (ev.instance_date === todayIso) {
      return localDateTimeMs(ev.instance_date, ev.end_hhmm) < nowMs;
    }
  }
  return false;
}

function buildEventMetaLines(ev, state, nowMs) {
  const span = ev.all_day ? '全天' : `${ev.start_hhmm} – ${ev.end_hhmm}`;
  const lines = [`${span} · ${formatEventReminder(ev)}`];
  const repeat = describeEventRepeat(ev);
  if (repeat && repeat !== '不重复') {
    lines.push(repeat);
  }
  const adjLine = buildAdjacentLine(state, ev);
  if (adjLine) {
    lines.push(adjLine);
  }
  const ended = isDetailEventEnded(ev, state, nowMs);
  if (ev.reminder_policy === 'alarm' && ev.alarm_status && !ended) {
    const alarm = describeAlarmStatus(ev.alarm_status);
    lines.push(`响铃状态：${alarm.label || alarm.code}`);
  }
  const conflict = describeConflictLine(state, ev);
  if (conflict) {
    lines.push(conflict);
  }
  return lines;
}

function buildLocationLineHtml(location) {
  if (!location) {
    return '';
  }
  const raw = String(location).trim();
  if (/^https?:\/\/\S+$/.test(raw)) {
    const href = escapeHtml(raw);
    return '<div class="detail-line">地点：<a class="detail-link" ' +
      `href="${href}" data-external-url="${href}" ` +
      `target="_blank" rel="noopener noreferrer">${href}</a></div>`;
  }
  return `<div class="detail-line">地点：${escapeHtml(raw)}</div>`;
}

function describeSyncOriginLine(ev) {
  const dt = new Date(ev.updated_at || '');
  if (Number.isNaN(dt.getTime())) {
    return '';
  }
  const hhmm = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  const source = { local: '本机', feishu: '飞书' }[ev.source] ||
    ev.source || '本机';
  return `来源 ${source} · 更新于 ${hhmm}`;
}

function buildTodoMetaLines(td, state) {
  const desc = describeTodoStatus(td, state.todayIso);
  const lines = [desc.subtitle];
  if (td.locked) {
    lines.push('本机锁 · 仅本机可改');
  }
  return lines;
}

function buildTodoTagsHtml(td) {
  return normalizeTodoTags(td.tags).map((tag) => {
    const safe = escapeHtml(tag);
    return `<button class="detail-tag-btn" type="button" ` +
      `data-filter-tag="${safe}">#${safe}</button>`;
  }).join(' ');
}

function actionBtn(label, attr, extraCls) {
  return `<button class="cmd-quiet outlined mini ${extraCls || ''}" ` +
    `type="button" ${attr}>${label}</button>`;
}

function buildEventActionsHtml() {
  return actionBtn('改时间', 'data-detail-action="time"') +
    actionBtn('编辑', 'data-detail-action="edit"') +
    actionBtn('删除', 'data-detail-action="delete"', 'danger');
}

function canSkipNext(item) {
  return isRecurringTodo(item) && item.enabled && item.assignee !== 'none';
}

function buildRolePrimaryButtons(item, id, dis, cloud) {
  if (!isTodoActive(item)) {
    return actionBtn(
      '恢复未完成', `data-toggle-todo="${id}" aria-pressed="true" ${dis}`
    );
  }
  if (item.assignee === 'none') {
    return actionBtn('完成', `data-toggle-todo="${id}" ${dis}`) +
      actionBtn('定闹钟', `data-detail-action="alarm" ${dis}`, 'alarm');
  }
  if (item.assignee === '@me') {
    return actionBtn('改时间', `data-detail-action="time" ${dis}`);
  }
  if (!cloud) {
    return actionBtn(
      '立即触发', `data-trigger-todo="${id}" disabled title="云端触发需联网"`
    );
  }
  return actionBtn('立即触发', `data-trigger-todo="${id}" ${dis}`);
}

function buildTodoActionsHtml(item, state) {
  const id = escapeHtml(item.todo_id);
  const blocked = Boolean(item.locked) && !isLocalSessionState(state);
  const dis = blocked ? 'disabled' : '';
  const cloud = state.mode === 'cloud' && state.connectionStatus === 'online';
  const primary = buildRolePrimaryButtons(item, id, dis, cloud);
  const skipLabel = item.skip_next ? '恢复下次' : '跳过下次';
  const skipBtn = canSkipNext(item)
    ? actionBtn(skipLabel, `data-skip-next="${id}" ${dis}`)
    : '';
  return primary + skipBtn +
    actionBtn('改标题', `data-detail-action="title" ${dis}`) +
    actionBtn('编辑', `data-detail-action="edit" ${dis}`) +
    actionBtn('删除', `data-detail-action="delete" ${dis}`, 'danger');
}

function buildEventScopeConfirmHtml(pending) {
  const verb = pending.action === 'delete' ? '删除' : '修改';
  return `<div class="inline-confirm" role="alert">
    <span class="detail-line">这是重复日程，请选择${verb}范围：</span>
    <div class="inline-actions scope-actions">
      <button class="cmd-quiet outlined mini" type="button"
        data-scope="single">仅此一次</button>
      <button class="cmd-quiet outlined mini" type="button"
        data-scope="future">本次及以后</button>
      <button class="cmd-quiet outlined mini danger" type="button"
        data-scope="all">整个系列</button>
      <button class="cmd-quiet mini" type="button"
        data-confirm-cancel>取消</button>
    </div>
  </div>`;
}

function buildPendingConfirmHtml(kind, pending, itemKey) {
  if (!pending || pending.key !== itemKey) {
    return '';
  }
  if (kind === 'event') {
    return buildEventScopeConfirmHtml(pending);
  }
  return `<div class="inline-confirm" role="alert">
    <span class="detail-line">这是周期任务，操作将应用到整个系列。</span>
    <div class="inline-actions">
      <button class="cmd-quiet outlined mini" type="button"
        data-confirm-cancel>取消</button>
      <button class="cmd-primary mini" type="button"
        data-confirm-ok>继续</button>
    </div>
  </div>`;
}

function buildSummaryBlockHtml(kind, item) {
  const summary = kind === 'todo' ? item.result_summary : item.notes;
  if (!summary) {
    return '';
  }
  const copyBtn = kind === 'todo' && item.result_summary
    ? '<button class="text-btn" type="button" data-copy-summary>复制摘要</button>'
    : '';
  return `<div class="detail-line detail-summary">${escapeHtml(summary)}</div>${copyBtn}`;
}

function buildDetailBodyHtml(kind, item, state, ui) {
  const nowMs = ui?.nowMs ?? state.nowMs ?? Date.now();
  const lines = kind === 'event'
    ? buildEventMetaLines(item, state, nowMs)
    : buildTodoMetaLines(item, state);
  const origin = kind === 'event' ? describeSyncOriginLine(item) : '';
  if (origin) {
    lines.push(origin);
  }
  const locHtml = kind === 'event' ? buildLocationLineHtml(item.location) : '';
  const tagsHtml = kind === 'todo' ? buildTodoTagsHtml(item) : '';
  const tagsLine = tagsHtml ? `<div class="detail-line">${tagsHtml}</div>` : '';
  return lines.map((line) => (
    `<div class="detail-line">${escapeHtml(line)}</div>`
  )).join('') + tagsLine + locHtml + buildSummaryBlockHtml(kind, item);
}

export function buildItemDetailHtml(kind, item, state, ui) {
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  const id = escapeHtml(item[idKey]);
  const itemKey = `${kind}:${item[idKey]}`;
  const metaHtml = buildDetailBodyHtml(kind, item, state, ui);
  const busy = ui?.inlineEdit?.key === itemKey ||
    ui?.pendingConfirm?.key === itemKey;
  const actions = kind === 'event'
    ? buildEventActionsHtml()
    : buildTodoActionsHtml(item, state);
  const actionRow = busy ? '' : `<div class="inline-actions">${actions}</div>`;
  const safeId = String(item[idKey]).replace(/[^A-Za-z0-9_-]/g, '_');
  const domId = `detail-${kind}-${safeId}`;
  return `<div class="detail-collapse open"><div class="detail-collapse-inner">
    <div class="inline-detail" id="${domId}" ` +
    `data-detail-kind="${kind}" data-detail-id="${id}">
    <div class="detail-meta">${metaHtml}</div>
    ${buildInlineEditorHtml(kind, item, state, ui)}
    ${buildPendingConfirmHtml(kind, ui?.pendingConfirm, itemKey)}
    ${actionRow}
  </div></div></div>`;
}
