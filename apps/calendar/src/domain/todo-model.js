import { describeAlarmStatus } from './calendar-model.js';
import {
  addDaysIso,
  DOW_LABELS,
  isoWeekday,
  mondayIndexFromIso
} from './date-time.js';
import { normalizeTodoTags } from './todo-inline-parser.js';

export {
  cleanInlineTokens,
  normalizeTodoTags,
  parseInlineSchedule,
  parseInlineTags,
  parseInlineTokens
} from './todo-inline-parser.js';

export const TODO_SCHEDULES = Object.freeze([
  '今天', '明天', '指定日期', '每天', '工作日', '每周'
]);

export const TODO_PRESET_TAGS = Object.freeze([
  '工作', '个人', '项目', '生活'
]);

const RECURRING_KINDS = Object.freeze(['daily', 'weekdays', 'weekly']);

const UI_TO_KIND = Object.freeze({
  once: 'once',
  daily: 'daily',
  weekdays: 'weekdays',
  weekly: 'weekly',
  '今天': 'once',
  '明天': 'once',
  '指定日期': 'once',
  '每天': 'daily',
  '工作日': 'weekdays',
  '每周': 'weekly',
  '每周五': 'weekly'
});

export function isRecurringTodo(todo) {
  return (
    todo.assignee !== 'none' &&
    RECURRING_KINDS.includes(todo.schedule_kind)
  );
}

export function isTodoActive(todo) {
  return isRecurringTodo(todo) ? Boolean(todo.enabled) : !todo.done;
}

export function isTodoRetreated(todo) {
  if (isRecurringTodo(todo)) {
    return !todo.enabled;
  }
  if (todo.done) {
    return true;
  }
  return (
    todo.alarm_status === 'MISSED' ||
    todo.last_delivery_status === 'EXPIRED'
  );
}

export function isAgentAssignee(assignee) {
  return (
    typeof assignee === 'string' &&
    assignee.startsWith('@') &&
    assignee !== '@me'
  );
}

export function isLocalSessionState(state) {
  return Boolean(
    state.isLocalDevice ?? (
      state.mode !== 'cloud' || state.identity?.source === 'local'
    )
  );
}

export function cronExpressionForTodo(todo) {
  const [hh, mm] = String(todo.time_hhmm || '09:00').split(':').map(Number);
  let dow = '*';
  if (todo.schedule_kind === 'weekdays') {
    dow = '1-5';
  } else if (todo.schedule_kind === 'weekly') {
    dow = String(todo.weekly_dow ?? 5);
  }
  return `${mm} ${hh} * * ${dow}`;
}

export function summarizeTodos(todos) {
  let openCount = 0;
  let cycleCount = 0;
  let meCount = 0;
  let agentCount = 0;
  for (const item of todos || []) {
    const recurring = isRecurringTodo(item);
    const active = isTodoActive(item);
    cycleCount += Number(recurring && active);
    openCount += Number(!recurring && !item.done);
    meCount += Number(active && item.assignee === '@me');
    agentCount += Number(active && isAgentAssignee(item.assignee));
  }
  return { openCount, cycleCount, meCount, agentCount };
}

function resolveOnceDate(rawSched, draft, existing, todayIso) {
  if (rawSched === '今天') {
    return todayIso;
  }
  if (rawSched === '明天') {
    return addDaysIso(todayIso, 1);
  }
  return draft.once_date || draft.date || existing?.once_date || todayIso;
}

function resolveWeeklyDow(rawSched, draft, existing) {
  if (rawSched === '每周五' && draft.weekly_dow === undefined) {
    return 5;
  }
  const candidate = draft.weekly_dow ?? existing?.weekly_dow ?? 5;
  const num = Number(candidate);
  return Number.isInteger(num) && num >= 0 && num <= 6 ? num : 5;
}

export function todoAppliesOnDate(todo, iso) {
  if (!todo) {
    return false;
  }
  if (todo.assignee === 'none') {
    return !todo.done && Boolean(todo.once_date) && todo.once_date === iso;
  }
  if (!isTodoActive(todo)) {
    return false;
  }
  const kind = todo.schedule_kind;
  if (kind === 'daily') {
    return true;
  }
  if (kind === 'weekdays') {
    return mondayIndexFromIso(iso) < 5;
  }
  if (kind === 'weekly') {
    return isoWeekday(iso) === Number(todo.weekly_dow ?? 5);
  }
  return Boolean(todo.once_date) && todo.once_date === iso;
}

export function todoTimeSortKey(todo) {
  return todo.assignee !== 'none' && todo.time_hhmm
    ? todo.time_hhmm
    : '99:99';
}

function resolveTodoWindow(assignee, draft, existing, todayIso) {
  if (assignee === 'none') {
    const once = draft.once_date !== undefined
      ? draft.once_date
      : draft.date !== undefined
        ? draft.date
        : existing?.once_date;
    return {
      schedule_kind: null,
      time_hhmm: null,
      once_date: once || null,
      weekly_dow: null
    };
  }
  const rawSched = draft.schedule_kind ?? draft.schedule ??
    existing?.schedule_kind ?? 'once';
  const kind = UI_TO_KIND[rawSched] || 'once';
  const time = draft.time_hhmm || draft.time || existing?.time_hhmm || '09:00';
  return {
    schedule_kind: kind,
    time_hhmm: time,
    once_date: kind === 'once'
      ? resolveOnceDate(rawSched, draft, existing, todayIso)
      : null,
    weekly_dow: kind === 'weekly'
      ? resolveWeeklyDow(rawSched, draft, existing)
      : null
  };
}

function resolveTodoMetadata(draft, existing, defaultTz) {
  return {
    timezone: draft.timezone || existing?.timezone || defaultTz,
    done: draft.done ?? existing?.done ?? false,
    enabled: draft.enabled ?? existing?.enabled ?? true,
    locked: draft.locked ?? existing?.locked ?? false,
    skip_next: draft.skip_next ?? existing?.skip_next ?? false,
    ttl_seconds: draft.ttl_seconds ?? existing?.ttl_seconds ?? 900,
    tags: draft.tags !== undefined
      ? normalizeTodoTags(draft.tags)
      : normalizeTodoTags(existing?.tags)
  };
}

export function buildTodoSetParams(draft, existing, context) {
  const todayIso = context?.todayIso || '2026-01-01';
  const defaultTz = context?.timezone || 'Asia/Shanghai';
  const assignee = draft.assignee ?? draft.target ??
    existing?.assignee ?? 'none';
  const win = resolveTodoWindow(assignee, draft, existing, todayIso);
  const meta = resolveTodoMetadata(draft, existing, defaultTz);
  const payload = {
    text: String(draft.text ?? existing?.text ?? '').trim(),
    assignee,
    ...win,
    ...meta
  };
  if (existing?.todo_id) {
    payload.todo_id = existing.todo_id;
    payload.base_revision = existing.revision;
  }
  return payload;
}

const KIND_LABELS = Object.freeze(
  Object.assign(Object.create(null), { daily: '每天', weekdays: '工作日' })
);

export function todoScheduleUiValue(todo, todayIso) {
  if (!todo || todo.assignee === 'none' || !todo.schedule_kind) {
    return '工作日';
  }
  const label = KIND_LABELS[todo.schedule_kind];
  if (label) {
    return label;
  }
  if (todo.schedule_kind === 'weekly') {
    return '每周';
  }
  if (todo.once_date === todayIso) {
    return '今天';
  }
  return todo.once_date === addDaysIso(todayIso, 1) ? '明天' : '指定日期';
}

export function formatTodoWhenLabel(todo, todayIso) {
  const label = KIND_LABELS[todo.schedule_kind];
  if (label) {
    return label;
  }
  if (todo.schedule_kind === 'weekly') {
    return `每${DOW_LABELS[todo.weekly_dow ?? 5]}`;
  }
  if (todo.once_date === todayIso) {
    return '今天';
  }
  return todo.once_date ? todo.once_date.slice(5) : '单次';
}

function appendTodoFlags(parts, todo) {
  if (todo.skip_next) {
    parts.push('已跳过下次');
  }
  if (todo.locked) {
    parts.push('LOCKED 本机锁');
  }
  return parts.join(' · ');
}

function describeMeTodo(todo, whenLabel) {
  const alarm = describeAlarmStatus(todo.alarm_status);
  const subtitle = appendTodoFlags(
    [whenLabel, `本机闹钟 ${alarm.code}`], todo
  );
  return { dotClass: alarm.dotClass, code: alarm.code, subtitle };
}

function describeAgentTodo(todo, whenLabel) {
  const spec = isRecurringTodo(todo)
    ? `cron ${cronExpressionForTodo(todo)}`
    : `${whenLabel} ${todo.time_hhmm}`;
  const status = todo.last_delivery_status || '等待触发';
  let dotClass = 'off';
  if (status === 'COMPLETED') {
    dotClass = 'ok';
  } else if (status === 'PENDING' || status === 'DISPATCHING') {
    dotClass = 'mark';
  }
  const subtitle = appendTodoFlags([spec, status], todo);
  return { dotClass, code: status, subtitle };
}

export function describeTodoStatus(todo, todayIso) {
  if (todo.assignee === 'none') {
    if (todo.done) {
      return { dotClass: 'off', code: '', subtitle: '已完成' };
    }
    const dated = todo.once_date ? ` · ${todo.once_date.slice(5)}` : '';
    return {
      dotClass: 'off',
      code: '',
      subtitle: `普通待办 · 不设唤醒${dated}`
    };
  }
  const whenLabel = formatTodoWhenLabel(todo, todayIso);
  if (isRecurringTodo(todo) && !todo.enabled) {
    return { dotClass: 'off', code: 'PAUSED', subtitle: `${whenLabel} · 已暂停` };
  }
  if (!isRecurringTodo(todo) && todo.done) {
    return { dotClass: 'off', code: 'DONE', subtitle: `${whenLabel} · 已完成` };
  }
  if (todo.assignee === '@me') {
    return describeMeTodo(todo, whenLabel);
  }
  if (isAgentAssignee(todo.assignee)) {
    return describeAgentTodo(todo, whenLabel);
  }
  return { dotClass: 'off', code: '', subtitle: whenLabel };
}

function matchesAgentToken(tok, agentId) {
  return (
    tok.kind === 'agent' &&
    !tok.revoked_at &&
    (tok.label === agentId || tok.label.startsWith(`${agentId}:`))
  );
}

export function deriveAgentGrants(agents, tokens) {
  const safeTokens = tokens || [];
  return (agents || []).map((ag) => {
    const matched = safeTokens.filter((t) => matchesAgentToken(t, ag.agent_id));
    const scopeSet = new Set(matched.flatMap((t) => t.scopes || []));
    const canRead = scopeSet.has('event.read') || scopeSet.has('todo.read');
    const canWrite = scopeSet.has('event.write') || scopeSet.has('todo.write');
    return {
      ...ag,
      canRead,
      canWrite,
      tokenIds: matched.map((t) => t.token_id)
    };
  });
}
