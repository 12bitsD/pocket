import { localDateTimeMs } from '../domain/date-time.js';
import { isRecurringTodo } from '../domain/todo-model.js';

export function sortPlainTodos(items, mode) {
  const list = [...items];
  if (mode === 'created') {
    return list.sort((a, b) => (
      String(b.created_at || '').localeCompare(String(a.created_at || ''))
    ));
  }
  if (mode === 'tag') {
    return list.sort((a, b) => (
      String(a.tags?.[0] || '￿').localeCompare(String(b.tags?.[0] || '￿'))
    ));
  }
  return list;
}

export function describeTodoToggleFeedback(todo, willBeDone) {
  if (!willBeDone || todo.assignee !== '@me' || isRecurringTodo(todo)) {
    return '';
  }
  const when = todo.once_date && todo.time_hhmm
    ? localDateTimeMs(todo.once_date, todo.time_hhmm)
    : 0;
  return when > Date.now() ? '已完成，已取消该次响铃' : '';
}

export function shouldOfferPauseUndo(todo) {
  return isRecurringTodo(todo) && Boolean(todo.enabled);
}
