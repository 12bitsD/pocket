import { handleDatePanelKeyDown } from './pickers.js';
import {
  clearQuickCardDraft,
  getSessionStorage
} from './quick-card-draft.js';
import { handleQuickCardInputImpl } from './quick-card-input.js';
import {
  closeQuickCard,
  syncQuickCardDom
} from './quick-card-overlay.js';
import { submitQuickCard } from './quick-card-submit.js';
import {
  applyQuickCardTimePick,
  stepQuickCardTime,
  syncTodoRepeatFromDate
} from './quick-card-time.js';
import { buildQuickCardHtml } from './quick-card-view.js';

export {
  closeQuickCardWithGuard,
  handleQuickCardClick,
  saveQuickCardAndReopen
} from './quick-card-actions.js';
export {
  closeQuickCard,
  openQuickCard,
  syncQuickCardDom
} from './quick-card-overlay.js';
export { buildQuickCardHtml };
export { applyQuickCardTimePick, stepQuickCardTime };

export function handleQuickCardKeyDown(ui, event) {
  const card = ui.quickCard;
  if (!card) {
    return false;
  }
  const todayIso = ui.store.getState().todayIso;
  return handleDatePanelKeyDown(
    ui.doc.querySelector('#quick-card'),
    event,
    todayIso,
    (_tid, val) => {
      card.draft.date = val;
      syncTodoRepeatFromDate(card.draft, todayIso);
    }
  );
}

export function handleQuickCardInput(ui, event) {
  handleQuickCardInputImpl(ui, event, () => syncQuickCardDom(ui));
}

export function handleQuickCardSubmit(ui, event) {
  event.preventDefault();
  if (event.isComposing) {
    return null;
  }
  const kind = ui.quickCard?.kind;
  return submitQuickCard(ui, () => {
    clearQuickCardDraft(getSessionStorage(ui.doc), kind);
    closeQuickCard(ui);
  });
}
