import { addDaysIso, minutesToHhmm, toMinutes } from '../domain/date-time.js';
import { normalizeTodoTags } from '../domain/todo-model.js';
import {
  syncEventEndOnStartEdit,
  updateFormDialogDom
} from './dialog-preview.js';
import {
  runSafely,
  selectCalendarDate,
  showUndoToast,
  toggleSecretInput
} from './dom-handlers.js';
import {
  handleDialogTagChipClick,
  handleFeishuDialogSubmit
} from './extra-handlers.js';
import { handlePickerClick, syncPickerDisplay } from './pickers.js';

export { syncEventEndOnStartEdit, updateFormDialogDom };

const EVENT_START_ID = 'ev-start';
const EVENT_END_ID = 'ev-end';

function eventField(form, fieldId) {
  return form.querySelector(`#${fieldId}`);
}

function syncEventTimeField(form, fieldId, value) {
  syncPickerDisplay(form, fieldId, value, 'time');
}

function applyDurationShortcut(ui, form, durBtn) {
  const startVal = eventField(form, EVENT_START_ID)?.value || '';
  if (!startVal) {
    return true;
  }
  const endEl = eventField(form, EVENT_END_ID);
  if (endEl) {
    const mins = Number(durBtn.dataset.durMins);
    const nextEnd = minutesToHhmm(toMinutes(startVal) + mins);
    endEl.value = nextEnd;
    syncEventTimeField(form, EVENT_END_ID, nextEnd);
    updateFormDialogDom(form, ui.store.getState().todayIso);
  }
  return true;
}

function applyTimelessTodoClick(ui, form) {
  const startEl = eventField(form, EVENT_START_ID);
  const endEl = eventField(form, EVENT_END_ID);
  if (!startEl || !endEl) {
    return;
  }
  if (startEl.value) {
    startEl.value = '';
    endEl.value = '';
    syncEventTimeField(form, EVENT_START_ID, '');
    syncEventTimeField(form, EVENT_END_ID, '');
  } else {
    startEl.value = '10:00';
    endEl.value = '11:00';
    syncEventTimeField(form, EVENT_START_ID, '10:00');
    syncEventTimeField(form, EVENT_END_ID, '11:00');
  }
  updateFormDialogDom(form, ui.store.getState().todayIso);
}

function applyDateShortcutClick(ui, form, event) {
  const timelessBtn = event.target.closest('[data-timeless-todo]');
  if (timelessBtn) {
    applyTimelessTodoClick(ui, form);
    return true;
  }
  const durBtn = event.target.closest('[data-dur-mins]');
  if (durBtn) {
    return applyDurationShortcut(ui, form, durBtn);
  }
  const evDateBtn = event.target.closest('[data-date-offset]');
  const tdDateBtn = event.target.closest('[data-todo-date-offset]');
  const btn = evDateBtn || tdDateBtn;
  if (!btn) {
    return false;
  }
  const targetId = evDateBtn ? 'ev-date' : 'td-date';
  const rawOff = evDateBtn
    ? btn.dataset.dateOffset
    : btn.dataset.todoDateOffset;
  const input = form.querySelector(`#${targetId}`);
  if (input) {
    const today = ui.store.getState().todayIso;
    const nextIso = addDaysIso(today, Number(rawOff));
    input.value = nextIso;
    syncPickerDisplay(form, targetId, nextIso, 'date');
    updateFormDialogDom(form, today);
  }
  return true;
}

const DELETE_SPECS = Object.freeze({
  event: Object.freeze({
    listKey: 'masterEvents',
    idKey: 'event_id',
    removeKey: 'removeEvent',
    saveKey: 'saveEvent',
    label: '日程已删除'
  }),
  todo: Object.freeze({
    listKey: 'todos',
    idKey: 'todo_id',
    removeKey: 'removeTodo',
    saveKey: 'saveTodo',
    label: 'Todo 已删除'
  })
});

function closeFormDialog(ui) {
  ui.doc.querySelector('#form-dialog')?.close();
}

function handleDeleteWithUndo(ui, kind, btn) {
  const spec = DELETE_SPECS[kind] || DELETE_SPECS.todo;
  const st = ui.store.getState();
  const snap = st[spec.listKey].find(
    (item) => item[spec.idKey] === ui.editingId
  );
  const call = ui.store[spec.removeKey](ui.editingId);
  runSafely(ui, call, '', {
    trigger: btn,
    onOk: () => {
      closeFormDialog(ui);
      if (snap) {
        const draft = { ...snap };
        delete draft[spec.idKey];
        delete draft.base_revision;
        showUndoToast(ui, spec.label, () => ui.store[spec.saveKey](draft));
      }
    }
  });
}

const EDIT_DIALOG_ACTIONS = [
  ['#skip-next-todo', (ui, btn) => runSafely(
    ui, ui.store.toggleSkipNext(ui.editingId), '已更新跳过状态',
    { onOk: () => closeFormDialog(ui), trigger: btn }
  )],
  ['#trigger-todo', (ui, btn) => runSafely(
    ui, ui.store.triggerAgentTodo(ui.editingId), '已触发 Agent 执行',
    { onOk: () => closeFormDialog(ui), trigger: btn }
  )],
  ['#delete-event', (ui, btn) => handleDeleteWithUndo(ui, 'event', btn)],
  ['#delete-todo', (ui, btn) => handleDeleteWithUndo(ui, 'todo', btn)]
];

export function handleDialogClick(ui, event) {
  const form = ui.doc.querySelector('#active-form');
  const secretBtn = event.target.closest('[data-toggle-secret]');
  if (secretBtn) {
    toggleSecretInput(form, secretBtn);
    return;
  }
  const tagBtn = event.target.closest('[data-dialog-tag]');
  if (tagBtn) {
    handleDialogTagChipClick(form, tagBtn);
    return;
  }
  const todayIso = ui.store.getState().todayIso;
  const picked = handlePickerClick(form, event, todayIso, (tid) => {
    if (tid === 'ev-start') {
      syncEventEndOnStartEdit(form, { target: { id: 'ev-start' } });
    }
    updateFormDialogDom(form, todayIso);
  });
  if (picked || applyDateShortcutClick(ui, form, event) || !ui.editingId) {
    return;
  }
  for (const [selector, handler] of EDIT_DIALOG_ACTIONS) {
    const btn = event.target.closest(selector);
    if (btn) {
      handler(ui, btn);
      return;
    }
  }
}

function submitTodoDialog(ui, fd, submitBtn) {
  const target = String(fd.get('target') || 'none');
  const call = ui.store.saveTodo({
    todo_id: ui.editingId,
    text: fd.get('text'),
    assignee: target,
    schedule: fd.get('schedule'),
    time_hhmm: fd.get('time'),
    once_date: fd.get('date'),
    weekly_dow: fd.get('weekly_dow'),
    locked: target === '@me' && Boolean(fd.get('locked')),
    tags: normalizeTodoTags(fd.get('tags'))
  });
  runSafely(ui, call, 'Todo 已保存', {
    onOk: () => closeFormDialog(ui),
    trigger: submitBtn
  });
}

function submitEventDialog(ui, fd, submitBtn) {
  const date = String(fd.get('date') || ui.store.getState().selectedDate);
  const start = String(fd.get('start') || '');
  if (!start && !ui.editingId) {
    const call = ui.store.saveTodo({
      text: fd.get('title'),
      assignee: 'none',
      once_date: date,
      time_hhmm: null
    });
    runSafely(ui, call, 'Todo 已保存', {
      trigger: submitBtn,
      onOk: () => {
        closeFormDialog(ui);
        selectCalendarDate(ui, date);
      }
    });
    return;
  }
  const draft = {
    event_id: ui.editingId,
    event_date: date,
    start_hhmm: fd.get('start'),
    end_hhmm: fd.get('end'),
    title: fd.get('title'),
    reminder: fd.get('reminder')
  };
  if (fd.has('location')) {
    draft.location = fd.get('location');
  }
  if (fd.has('repeat')) {
    draft.repeat = fd.get('repeat');
  }
  const call = ui.store.saveEvent(draft);
  runSafely(ui, call, '日程已保存', {
    trigger: submitBtn,
    onOk: () => {
      closeFormDialog(ui);
      selectCalendarDate(ui, date);
    }
  });
}

export function handleDialogSubmit(ui, event) {
  event.preventDefault();
  const form = ui.doc.querySelector('#active-form');
  const submitBtn = form.querySelector('button[type="submit"]');
  const fd = new FormData(form);
  const kind = form.dataset.kind;
  if (kind === 'agent') {
    const call = ui.store.saveAgent({
      agentId: fd.get('agentId'),
      name: fd.get('name'),
      endpointUrl: fd.get('endpointUrl'),
      credential: fd.get('credential')
    });
    runSafely(ui, call, 'Agent 配置已保存', {
      onOk: () => closeFormDialog(ui),
      trigger: submitBtn
    });
    return;
  }
  if (kind === 'feishu') {
    handleFeishuDialogSubmit(ui, fd, submitBtn, () => closeFormDialog(ui));
    return;
  }
  if (kind === 'todo') {
    submitTodoDialog(ui, fd, submitBtn);
    return;
  }
  submitEventDialog(ui, fd, submitBtn);
}
