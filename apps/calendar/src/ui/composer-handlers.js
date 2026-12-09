import { addDaysIso } from '../domain/date-time.js';
import {
  cleanInlineTokens,
  parseInlineSchedule,
  parseInlineTags,
  parseInlineTokens,
  validateComposerDraft
} from '../domain/todo-model.js';
import { submitInlineTitleForm } from './item-detail.js';
import { runSafely, showToast } from './mobile-ux.js';
import { syncPickerDisplay } from './pickers.js';
import { formatComposerWhenSummary } from './todo-view.js';

export { validateComposerDraft };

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

const INLINE_HINT_RE = /[@#:\d今明每周工作]/;

function syncInlineComposerTokens(ui, target) {
  const text = ui.composer.text;
  if (!INLINE_HINT_RE.test(text)) {
    return;
  }
  const agentIds = ui.store.getState().agents.map((a) => a.agent_id);
  const parsed = parseInlineTokens(ui.composer.text, agentIds);
  let rerender = applyInlineSchedulePatch(ui, ui.composer.text);
  if (parsed.target && parsed.target !== ui.composer.target) {
    ui.composer.target = parsed.target;
    rerender = true;
  }
  if (parsed.time && parsed.time !== ui.composer.time) {
    ui.composer.time = parsed.time;
    ui.composer.timeTouched = true;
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

function nextFutureAlarmSlot(now) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 15) / 10) * 10;
  const pad = (n) => String(n).padStart(2, '0');
  if (slot >= 1440) {
    return { schedule: '明天', dayOffset: 1, time: '07:30' };
  }
  return {
    schedule: '今天',
    dayOffset: 0,
    time: `${pad(Math.floor(slot / 60))}:${pad(slot % 60)}`
  };
}

export function ensureComposerFutureSlot(ui, now = new Date()) {
  const c = ui.composer;
  if (!c || c.timeTouched || c.target === 'none') {
    return false;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (c.schedule !== '今天' || c.time > hhmm) {
    return false;
  }
  const slot = nextFutureAlarmSlot(now);
  c.schedule = slot.schedule;
  c.time = slot.time;
  c.date = addDaysIso(ui.store.getState().todayIso, slot.dayOffset);
  return true;
}

export function handleComposerFocus(ui) {
  const rolled = ensureComposerFutureSlot(ui);
  if (ui.composer.expanded && !rolled) {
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
    if (!event.isComposing) {
      ensureComposerFutureSlot(ui);
      syncInlineComposerTokens(ui, target);
    }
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
  const state = ui.store.getState();
  const agentIds = state.agents.map((a) => a.agent_id);
  const text = cleanInlineTokens(ui.composer.text, agentIds) ||
    ui.composer.text.trim();
  if (!text) {
    return;
  }
  const now = new Date();
  const nowHhmm = `${String(now.getHours()).padStart(2, '0')}:` +
    String(now.getMinutes()).padStart(2, '0');
  const error = validateComposerDraft(ui.composer.text, ui.composer, {
    agents: state.agents,
    todayIso: state.todayIso,
    nowHhmm
  });
  if (error) {
    showToast(ui, error, { kind: 'error' });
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
  ui.composer.expanded = true;
  ui.prefs.agentMenuOpen = false;
  const msg = ui.composer.target === '@me'
    ? `已设闹钟 · ${ui.composer.schedule} ${ui.composer.time}`
    : '已保存 Todo';
  runSafely(ui, ui.store.saveTodo(draft), msg, { trigger });
}

export async function submitComposerPaste(ui, rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 50);
  if (lines.length === 0) {
    return [];
  }
  const saved = await runSafely(
    ui,
    Promise.all(lines.map((text) => ui.store.saveTodo({
      text, assignee: 'none'
    }))),
    `已添加 ${lines.length} 条待办`
  );
  if (saved) {
    ui.composer.text = '';
  }
  return saved || [];
}

export function handleContentSubmit(ui, event) {
  const formEl = event.target;
  const trigger = formEl.querySelector?.('button[type="submit"]');
  if (formEl.hasAttribute?.('data-inline-title-form')) {
    event.preventDefault();
    submitInlineTitleForm(ui, trigger);
    return;
  }
  if (formEl.id === 'quick-todo-form') {
    event.preventDefault();
    submitQuickTodoForm(ui, trigger);
    return;
  }
  if (formEl.id === 'cloud-link-form') {
    event.preventDefault();
    const fd = new FormData(formEl);
    const call = ui.store.connectCloud({
      baseUrl: fd.get('baseUrl'),
      namespace: fd.get('namespace')
    });
    runSafely(ui, call, '已连接 Pocket Cloud', { trigger });
  }
}
