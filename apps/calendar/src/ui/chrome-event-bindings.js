import { openFormDialog } from './dialogs.js';
import { handleContentClick, runSafely } from './dom-handlers.js';
import { bindPressRepeater } from './gesture-actions.js';
import { isCreateAnchorHit } from './mobile-ux.js';
import { handleTimeWheelKeyDown } from './pickers.js';
import { applyQuickCardWheelValue } from './quick-card-time.js';
import {
  closeQuickCardWithGuard,
  handleQuickCardClick,
  handleQuickCardInput,
  handleQuickCardKeyDown,
  handleQuickCardSubmit
} from './quick-card.js';
import {
  buildPendingQueueDialogHtml,
  describeQueuedMutations
} from './sync-honesty.js';

function openPendingQueueDialog(ui) {
  const st = ui.store.getState();
  const info = describeQueuedMutations(st);
  if (info.count === 0) {
    return;
  }
  openFormDialog(ui, {
    kind: 'pending-queue',
    title: `待同步变更（${info.count}）`,
    html: buildPendingQueueDialogHtml(st)
  });
}

export function bindHeaderStatusClick(ui) {
  const el = ui.doc.querySelector('#header-status');
  el?.addEventListener('click', () => openPendingQueueDialog(ui));
  el?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openPendingQueueDialog(ui);
    }
  });
}

export function bindToastUndo(ui) {
  ui.doc.querySelector('#toast')?.addEventListener('click', (ev) => {
    const undoBtn = ev.target.closest?.('[data-toast-undo]');
    if (undoBtn && ui.undoAction) {
      const fn = ui.undoAction;
      ui.undoAction = null;
      ui.undoStack = [];
      const toastEl = ui.doc.querySelector('#toast');
      toastEl?.classList.remove('show', 'interactive');
      runSafely(ui, fn(), '已恢复', { trigger: undoBtn });
    }
  });
}

function readStepDelta(btn) {
  const d = btn?.dataset || {};
  return Number(d.qcStep ?? d.qcEndStep ?? d.pickMinStep ?? 0);
}

function canRepeatQuickCardStep(ui, btn) {
  const d = ui.quickCard?.draft;
  if (!d) {
    return false;
  }
  const delta = readStepDelta(btn);
  const isEnd = Boolean(btn?.dataset?.qcEndStep);
  if (delta > 0) {
    return isEnd ? d.end !== '23:45' : d.start !== '23:45';
  }
  if (delta < 0) {
    if (!isEnd) {
      return d.start !== '00:00';
    }
    return d.end > d.start && d.end !== '00:15';
  }
  return true;
}

function bindQuickCardStepRepeater(ui, layer) {
  const stepSel = '[data-pick-min-step], [data-qc-step], [data-qc-end-step]';
  return bindPressRepeater(layer, stepSel, {
    onStep: (btn) => handleQuickCardClick(ui, { target: btn }),
    canContinue: (btn) => canRepeatQuickCardStep(ui, btn)
  });
}

export function bindQuickCardEvents(ui) {
  const doc = ui.doc;
  const layer = doc.querySelector('#quick-card-layer');
  layer?.addEventListener('keydown', (ev) => {
    if (handleQuickCardKeyDown(ui, ev)) {
      return;
    }
    const read = () => {
      const card = ui.quickCard;
      return card?.timeTarget === 'end' ? card.draft.end : card?.draft.start;
    };
    handleTimeWheelKeyDown(layer, ev, read, (_tid, val) => {
      applyQuickCardWheelValue(ui, val);
    });
  });
  layer?.addEventListener('click', (ev) => {
    const onBackdrop = ev.target === layer ||
      ev.target?.classList?.contains?.('quick-card-scrim');
    if (onBackdrop && isCreateAnchorHit(doc, ev.clientX, ev.clientY)) {
      closeQuickCardWithGuard(ui);
      return;
    }
    handleQuickCardClick(ui, ev);
  });
  layer?.addEventListener('input', (ev) => handleQuickCardInput(ui, ev));
  layer?.addEventListener('change', (ev) => handleQuickCardInput(ui, ev));
  layer?.addEventListener('compositionend', (ev) => {
    handleQuickCardInput(ui, { target: ev.target, isComposing: false });
  });
  doc.querySelector('#quick-card')?.addEventListener('submit', (ev) => {
    handleQuickCardSubmit(ui, ev);
  });
  bindQuickCardStepRepeater(ui, layer);
  const contentSteps =
    '[data-pick-min-step], [data-inline-step], [data-inline-end-step]';
  bindPressRepeater(doc.querySelector('#content'), contentSteps, {
    onStep: (btn) => handleContentClick(ui, { target: btn })
  });
}
