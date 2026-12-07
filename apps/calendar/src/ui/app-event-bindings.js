import { handleCalendarGridKeyDown } from './agenda-month-view.js';
import {
  handleComposerFocus,
  submitComposerPaste
} from './composer-handlers.js';
import {
  handleDialogClick,
  handleDialogInput,
  handleDialogSubmit,
  updateFormDialogDom
} from './dialog-handlers.js';
import {
  handleComposerInput,
  handleContentClick,
  handleContentSubmit,
  runSafely,
  selectCalendarDate,
  stepMonthView
} from './dom-handlers.js';
import {
  closeMoreMenu,
  handleFoldToggle,
  syncMoreMenuDom,
  toggleMoreMenu
} from './extra-handlers.js';
import {
  isCreateAnchorHit,
  requestActionConfirm
} from './mobile-ux.js';
import { handleTimeWheelKeyDown } from './pickers.js';
import { handleGlobalSearchInput } from './power-actions.js';
import { applyQuickCardWheelValue } from './quick-card-time.js';
import {
  closeQuickCardWithGuard,
  handleQuickCardClick,
  handleQuickCardInput,
  handleQuickCardKeyDown,
  handleQuickCardSubmit,
  openQuickCard
} from './quick-card.js';
import {
  bindPressRepeater,
  shouldAcceptNavTap
} from './gesture-actions.js';
import { openFormDialog } from './dialogs.js';
import {
  buildPendingQueueDialogHtml,
  describeQueuedMutations
} from './sync-honesty.js';
import {
  bindActionSheetGestures,
  handleActionSheetClick
} from './action-sheet-handlers.js';
import {
  resolveTrackpadMonthDelta,
  shouldCollapseComposerOnScroll
} from './action-sheet.js';

function bindOutsideMenuClose(ui) {
  ui.doc.addEventListener('click', (ev) => {
    if (ui.menuOpen && !ev.target.closest?.('.more-wrap')) {
      closeMoreMenu(ui);
    }
    if (ui.prefs?.agentMenuOpen && !ev.target.closest?.('.agent-route-wrap')) {
      ui.prefs.agentMenuOpen = false;
      ui.render();
    }
  });
}

function bindFormDialogCloseGuard(ui) {
  const formDlg = ui.doc.querySelector('#form-dialog');
  const requestClose = (ev) => {
    if (!ui.dialogDirty) {
      return;
    }
    ev?.preventDefault?.();
    requestActionConfirm(ui, {
      key: 'discard-form-dialog',
      title: '放弃未保存的修改？',
      text: '当前表单尚未保存，关闭后将丢失已填内容。',
      run: () => {
        ui.dialogDirty = false;
        formDlg.close();
      }
    });
  };
  formDlg.addEventListener('cancel', requestClose);
  ui.doc.querySelector('#dialog-close').addEventListener('click', (ev) => {
    if (!ui.dialogDirty) {
      formDlg.close();
      return;
    }
    requestClose(ev);
  });
}

function bindTopChromeListeners(ui, actions) {
  const doc = ui.doc;
  const store = ui.store;
  doc.querySelector('#bottom-nav').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-page]');
    if (!btn) {
      return;
    }
    const now = Date.now();
    const cur = store.getState().page;
    if (!shouldAcceptNavTap(ui.lastNavAt || 0, now, btn.dataset.page, cur)) {
      return;
    }
    ui.lastNavAt = now;
    actions.onNavigate(btn.dataset.page);
  });
  doc.querySelector('#back-button').addEventListener('click', () => {
    actions.onNavigate(store.getState().lastMainPage);
  });
  doc.querySelector('#create-button').addEventListener('click', () => {
    if (ui.quickCard) {
      closeQuickCardWithGuard(ui);
      return;
    }
    if (store.getState().page === 'todo') {
      openQuickCard(ui, 'todo', null, 'none');
      return;
    }
    actions.onOpenModal('event', null);
  });
  doc.querySelector('#more-button').addEventListener('click', () => {
    toggleMoreMenu(ui);
  });
  bindHeaderStatusClick(ui);
  doc.querySelector('#more-menu').addEventListener('click', (ev) => {
    handleContentClick(ui, ev);
    ui.menuOpen = false;
    syncMoreMenuDom(ui);
  });
  doc.querySelector('#confirm-dialog')?.addEventListener('click', (ev) => {
    handleContentClick(ui, ev);
  });
  bindOutsideMenuClose(ui);
  bindFormDialogCloseGuard(ui);
}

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

function bindHeaderStatusClick(ui) {
  const el = ui.doc.querySelector('#header-status');
  el?.addEventListener('click', () => openPendingQueueDialog(ui));
  el?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openPendingQueueDialog(ui);
    }
  });
}

function bindToastUndo(ui) {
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

function bindQuickCardEvents(ui) {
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
  doc.querySelector('#quick-card')?.addEventListener('submit', (ev) => {
    handleQuickCardSubmit(ui, ev);
  });
  const stepSel = '[data-pick-min-step], [data-qc-step], [data-qc-end-step]';
  bindPressRepeater(layer, stepSel, {
    onStep: (btn) => handleQuickCardClick(ui, { target: btn }),
    canContinue: () => {
      const d = ui.quickCard?.draft;
      return Boolean(d) && d.start !== '23:45' && d.end !== '23:45' &&
        !(d.start === '00:00' && (!d.end || d.end === '00:15'));
    }
  });
  const contentSteps =
    '[data-pick-min-step], [data-inline-step], [data-inline-end-step]';
  bindPressRepeater(doc.querySelector('#content'), contentSteps, {
    onStep: (btn) => handleContentClick(ui, { target: btn })
  });
}

function bindContentKeys(ui, content, ev) {
  const read = (tid) => (
    content.querySelector(`#${tid}`)?.value || ui.composer?.time || '09:00'
  );
  if (handleTimeWheelKeyDown(content, ev, read)) {
    return;
  }
  if (ui.store.getState().page === 'month') {
    handleCalendarGridKeyDown(ui, ev, (iso) => selectCalendarDate(ui, iso));
  }
}

function bindContentScroll(ui, content) {
  let lastTop = content.scrollTop || 0;
  content.addEventListener('scroll', () => {
    if (ui.menuOpen) {
      closeMoreMenu(ui);
    }
    const top = content.scrollTop || 0;
    const pickerOpen = Boolean(
      content.querySelector?.('[data-picker-slot]:not([hidden])')
    );
    if (shouldCollapseComposerOnScroll(top, lastTop, pickerOpen)) {
      for (const slot of content.querySelectorAll('[data-picker-slot]')) {
        slot.hidden = true;
      }
    }
    lastTop = top;
    const bar = ui.doc.querySelector('.topbar');
    const scrolled = String(top > 4);
    if (bar?.getAttribute('data-scrolled') !== scrolled) {
      bar?.setAttribute('data-scrolled', scrolled);
    }
  }, { passive: true });
  content.addEventListener('wheel', (ev) => {
    if (ui.store.getState().page !== 'month' ||
        !ev.target?.closest?.('.cal-surface')) {
      return;
    }
    const delta = resolveTrackpadMonthDelta(ev.deltaX, ev.deltaY);
    if (delta) {
      ev.preventDefault();
      stepMonthView(ui, delta);
    }
  }, { passive: false });
  ui.doc.querySelector('#page-title')?.addEventListener('dblclick', () => {
    content.scrollTo?.({ top: 0, behavior: 'smooth' });
  });
}

function bindContentClick(ui, content) {
  content.addEventListener('click', (ev) => {
    const link = ev.target.closest?.('[data-external-url]');
    const plugin = globalThis?.Capacitor?.Plugins?.PocketAlarm;
    if (link && typeof plugin?.openExternalUrl === 'function') {
      ev.preventDefault();
      const url = link.dataset.externalUrl || link.getAttribute('href');
      plugin.openExternalUrl({ url }).catch?.(() => null);
      return;
    }
    handleContentClick(ui, ev);
  });
}

function bindPaneAndFormEvents(ui) {
  const doc = ui.doc;
  const content = doc.querySelector('#content');
  bindContentScroll(ui, content);
  content.addEventListener('input', (ev) => {
    if (ev.target.name === 'globalSearch') {
      handleGlobalSearchInput(ui, ev.target);
      return;
    }
    handleComposerInput(ui, ev);
  });
  content.addEventListener('change', (ev) => handleComposerInput(ui, ev));
  content.addEventListener('focusin', (ev) => {
    if (ev.target.id === 'quick-todo-input') {
      handleComposerFocus(ui);
    }
  });
  content.addEventListener('paste', (ev) => {
    const text = ev.clipboardData?.getData('text') || '';
    if (ev.target.id === 'quick-todo-input' && text.includes('\n')) {
      ev.preventDefault();
      submitComposerPaste(ui, text);
    }
  });
  content.addEventListener('keydown', (ev) => bindContentKeys(ui, content, ev));
  content.addEventListener('submit', (ev) => handleContentSubmit(ui, ev));
  bindContentClick(ui, content);
  content.addEventListener('toggle', (ev) => handleFoldToggle(ui, ev), true);
  const form = doc.querySelector('#active-form');
  const syncDom = (ev) => {
    handleDialogInput(ui, ev);
    updateFormDialogDom(form);
  };
  form.addEventListener('input', syncDom);
  form.addEventListener('change', syncDom);
  form.addEventListener('click', (ev) => {
    if (!handleActionSheetClick(ui, ev)) {
      handleDialogClick(ui, ev);
    }
  });
  form.addEventListener('submit', (ev) => handleDialogSubmit(ui, ev));
  bindQuickCardEvents(ui);
  bindToastUndo(ui);
}

export function bindAppEvents(ui, actions) {
  bindTopChromeListeners(ui, actions);
  bindPaneAndFormEvents(ui);
  bindActionSheetGestures(ui);
}
