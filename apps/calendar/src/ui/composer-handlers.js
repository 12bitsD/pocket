import {
  cleanInlineTokens,
  parseInlineSchedule,
  parseInlineTags,
  parseInlineTokens
} from '../domain/todo-model.js';
import { runSafely } from './mobile-ux.js';
import { syncPickerDisplay } from './pickers.js';
import { formatComposerWhenSummary } from './todo-view.js';

export function syncComposerWhenSummaryText(content, composer) {
  const label = content?.querySelector('[data-composer-when-text]');
  if (label) {
    label.textContent = formatComposerWhenSummary(composer);
  }
}

function applyInlineSchedulePatch(ui, rawText) {
  const sched = parseInlineSchedule(rawText);
  if (!sched) {
    return false;
  }
  let changed = false;
  if (sched.schedule !== ui.composer.schedule) {
    ui.composer.schedule = sched.schedule;
    changed = true;
  }
  if (sched.weeklyDow !== null && sched.weeklyDow !== ui.composer.weeklyDow) {
    ui.composer.weeklyDow = sched.weeklyDow;
    changed = true;
  }
  return changed;
}

function syncInlineComposerTokens(ui, target) {
  const agentIds = ui.store.getState().agentGrants.map((a) => a.agent_id);
  const parsed = parseInlineTokens(ui.composer.text, agentIds);
  let rerender = applyInlineSchedulePatch(ui, ui.composer.text);
  if (parsed.target && parsed.target !== ui.composer.target) {
    ui.composer.target = parsed.target;
    rerender = true;
  }
  if (parsed.time && parsed.time !== ui.composer.time) {
    ui.composer.time = parsed.time;
    const content = ui.doc.querySelector('#content');
    if (content?.querySelector('#quick-time')) {
      syncPickerDisplay(content, 'quick-time', parsed.time, 'time');
      syncComposerWhenSummaryText(content, ui.composer);
    } else {
      rerender = true;
    }
  }
  if (!rerender) {
    return;
  }
  const pos = target.selectionStart ?? ui.composer.text.length;
  ui.render();
  const nextEl = ui.doc.querySelector('#quick-todo-input');
  nextEl?.focus();
  nextEl?.setSelectionRange(pos, pos);
}

export function handleComposerFocus(ui) {
  if (ui.composer.expanded) {
    return;
  }
  ui.composer.expanded = true;
  ui.render();
}

export function handleComposerInput(ui, event) {
  const target = event.target;
  if (target.id === 'quick-todo-input') {
    ui.composer.text = target.value;
    ui.composer.expanded = true;
    syncInlineComposerTokens(ui, target);
    return;
  }
  if (target.id === 'quick-time') {
    ui.composer.time = target.value;
    return;
  }
  if (target.id === 'quick-schedule') {
    ui.composer.schedule = target.value;
    ui.render();
    return;
  }
  if (target.id === 'quick-date') {
    ui.composer.date = target.value;
    return;
  }
  if (target.id === 'quick-dow') {
    ui.composer.weeklyDow = Number(target.value);
  }
}

function submitQuickTodoForm(ui, trigger) {
  const agentIds = ui.store.getState().agentGrants.map((a) => a.agent_id);
  const text = cleanInlineTokens(ui.composer.text, agentIds) ||
    ui.composer.text.trim();
  if (!text) {
    return;
  }
  const draft = {
    text,
    assignee: ui.composer.target,
    schedule: ui.composer.schedule,
    time_hhmm: ui.composer.time,
    once_date: ui.composer.target === 'none' ? null : ui.composer.date,
    weekly_dow: ui.composer.weeklyDow,
    tags: parseInlineTags(ui.composer.text)
  };
  ui.composer.text = '';
  ui.composer.whenOpen = false;
  ui.composer.expanded = false;
  ui.prefs.agentMenuOpen = false;
  const msg = ui.composer.target === '@me'
    ? `已设闹钟 · ${ui.composer.schedule} ${ui.composer.time}`
    : '已保存 Todo';
  runSafely(ui, ui.store.saveTodo(draft), msg, { trigger });
}

export function handleContentSubmit(ui, event) {
  const formEl = event.target;
  const trigger = formEl.querySelector?.('button[type="submit"]');
  if (formEl.id === 'quick-todo-form') {
    event.preventDefault();
    submitQuickTodoForm(ui, trigger);
    return;
  }
  if (formEl.id === 'cloud-login-form') {
    event.preventDefault();
    const fd = new FormData(formEl);
    const call = ui.store.connectCloud({
      baseUrl: fd.get('baseUrl'),
      token: fd.get('token')
    });
    runSafely(ui, call, '已连接 Pocket Cloud', { trigger });
    return;
  }
  if (formEl.id === 'pair-claim-form') {
    event.preventDefault();
    const fd = new FormData(formEl);
    const call = ui.store.claimPairing({
      baseUrl: fd.get('baseUrl'),
      code: fd.get('code'),
      name: fd.get('name')
    });
    runSafely(ui, call, '配对成功，本机设备密钥已激活', { trigger });
    return;
  }
  if (formEl.id === 'pair-uri-form') {
    event.preventDefault();
    const fd = new FormData(formEl);
    const call = ui.store.claimPairUri(fd.get('pairUri'), 'Web Client');
    runSafely(ui, call, '配对成功，已连接 Pocket Cloud', { trigger });
  }
}
