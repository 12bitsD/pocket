import { describeAlarmStatus } from './calendar-model.js';
import { addDaysIso, DOW_LABELS, localDateIso } from './date-time.js';
import {
  cronExpressionForTodo,
  isAgentAssignee,
  isRecurringTodo
} from './todo-model.js';

const KIND_LABELS = Object.freeze(
  Object.assign(Object.create(null), { daily: '每天', weekdays: '工作日' })
);

function plainTodoScheduleUiValue(todo, baseDate) {
  if (todo?.once_date === baseDate) {
    return '今天';
  }
  if (todo?.once_date === addDaysIso(baseDate, 1)) {
    return '明天';
  }
  return todo?.once_date ? '指定日期' : '工作日';
}

export function todoScheduleUiValue(todo, todayIso) {
  const baseDate = todayIso || localDateIso(0);
  if (!todo || todo.assignee === 'none' || !todo.schedule_kind) {
    return plainTodoScheduleUiValue(todo, baseDate);
  }
  const label = KIND_LABELS[todo.schedule_kind];
  if (label) {
    return label;
  }
  if (todo.schedule_kind === 'weekly') {
    return '每周';
  }
  if (todo.once_date === baseDate) {
    return '今天';
  }
  return todo.once_date === addDaysIso(baseDate, 1) ? '明天' : '指定日期';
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

const DELIVERY_LABELS = Object.freeze({
  COMPLETED: '已完成',
  PENDING: '排队中',
  DISPATCHING: '下发中',
  FAILED: '执行失败',
  EXPIRED: '已过期'
});

function appendTodoFlags(parts, todo) {
  if (todo.skip_next) {
    parts.push('已跳过下次');
  }
  if (todo.locked) {
    parts.push('本机已锁定');
  }
  return parts.join(' · ');
}

function describeMeTodo(todo, whenLabel) {
  const alarm = describeAlarmStatus(todo.alarm_status);
  const subtitle = appendTodoFlags(
    [whenLabel, `本机闹钟 · ${alarm.label}`], todo
  );
  return { dotClass: alarm.dotClass, code: alarm.code, subtitle };
}

function describeAgentTodo(todo, whenLabel) {
  const spec = isRecurringTodo(todo)
    ? `周期 ${cronExpressionForTodo(todo)}`
    : `${whenLabel} ${todo.time_hhmm}`;
  const rawStatus = todo.last_delivery_status || '';
  const label = DELIVERY_LABELS[rawStatus] || '等待触发';
  let dotClass = 'off';
  if (rawStatus === 'COMPLETED') {
    dotClass = 'ok';
  } else if (rawStatus === 'FAILED' || rawStatus === 'EXPIRED') {
    dotClass = 'alarm';
  } else if (rawStatus === 'PENDING' || rawStatus === 'DISPATCHING') {
    dotClass = 'mark';
  }
  const subtitle = appendTodoFlags([spec, label], todo);
  return { dotClass, code: rawStatus || 'WAITING', subtitle };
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
