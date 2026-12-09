import { reconcileFragment } from './dom-reconcile.js';
import { shouldAutoFocusDialog } from './dialogs.js';
import { closeMoreMenu } from './extra-handlers.js';
import { setShellInert } from './overlay-stack.js';
import {
  buildQuickCardModel,
  getSessionStorage,
  restoreQuickCardDraft
} from './quick-card-draft.js';
import { flushQuickCardDraftSave } from './quick-card-input.js';
import { bindQuickCardTimeWheel } from './quick-card-time.js';
import { buildQuickCardHtml } from './quick-card-view.js';

function ensureQuickCardA11y(form, card) {
  form.setAttribute('role', 'dialog');
  form.setAttribute('aria-modal', 'true');
  const title = card?.editId ? '编辑条目' : '新建条目';
  form.setAttribute('aria-label', title);
}

export function syncQuickCardDom(ui) {
  const layer = ui.doc.querySelector('#quick-card-layer');
  if (!layer) {
    return;
  }
  layer.hidden = !ui.quickCard;
  setShellInert(ui.doc, Boolean(ui.quickCard));
  const form = ui.doc.querySelector('#quick-card');
  if (form) {
    ensureQuickCardA11y(form, ui.quickCard);
    reconcileFragment(form, ui.quickCard ? buildQuickCardHtml(ui) : '');
    bindQuickCardTimeWheel(ui, form);
  }
}

export function openQuickCard(ui, kind, editId, presetRoute) {
  closeMoreMenu(ui);
  ui.quickCardReturnFocus = ui.doc.activeElement || null;
  const state = ui.store.getState();
  const card = buildQuickCardModel(state, kind, editId, presetRoute);
  if (!editId) {
    const saved = restoreQuickCardDraft(getSessionStorage(ui.doc), card.kind);
    if (saved) {
      card.draft = { ...card.draft, ...saved, todayIso: state.todayIso };
    }
  }
  ui.quickCard = card;
  ui.render();
  syncQuickCardDom(ui);
  if (shouldAutoFocusDialog(ui.doc)) {
    ui.doc.querySelector('#qc-title')?.focus?.();
  }
}

export function closeQuickCard(ui) {
  flushQuickCardDraftSave(ui);
  const target = ui.quickCardReturnFocus;
  ui.quickCardReturnFocus = null;
  ui.quickCard = null;
  syncQuickCardDom(ui);
  const fallback = ui.doc.querySelector('#create-button');
  const el = target?.isConnected ? target : fallback;
  el?.focus?.({ preventScroll: true });
}
