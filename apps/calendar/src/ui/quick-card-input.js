import { normalizeTodoTags } from '../domain/todo-model.js';
import {
  applyTitleHintsToDraft,
  getSessionStorage,
  parseInlineTitleHints,
  saveQuickCardDraft
} from './quick-card-draft.js';

function syncSaveButtons(doc, hasTitle) {
  const form = doc.querySelector('#quick-card');
  for (const btn of form?.querySelectorAll('.qc-save') || []) {
    btn.disabled = !hasTitle;
  }
}

function applyTitleHints(ui, el) {
  const card = ui.quickCard;
  if (card.editId || !/\s$/.test(el.value)) {
    return false;
  }
  const st = ui.store.getState();
  const hints = parseInlineTitleHints(el.value, st.todayIso, st.agents);
  const matched = hints.route || hints.start || hints.date || hints.tags.length;
  if (!matched || !hints.title) {
    return false;
  }
  card.draft = applyTitleHintsToDraft(card.draft, hints);
  el.value = hints.title;
  return true;
}

export function handleQuickCardInputImpl(ui, event, refresh) {
  const card = ui.quickCard;
  if (!card) {
    return;
  }
  const el = event.target;
  card.dirty = true;
  if (el.name === 'title') {
    card.draft.title = el.value;
    syncSaveButtons(ui.doc, Boolean(el.value.trim()));
    if (applyTitleHints(ui, el)) {
      refresh?.();
    }
  } else if (el.name === 'location') {
    card.draft.location = el.value;
  } else if (el.name === 'notes') {
    card.draft.notes = el.value;
  } else if (el.name === 'tags') {
    card.draft.tags = normalizeTodoTags(el.value);
  } else if (el.name === 'locked') {
    card.draft.locked = Boolean(el.checked);
  }
  if (!card.editId) {
    saveQuickCardDraft(getSessionStorage(ui.doc), card.kind, card.draft);
  }
}
