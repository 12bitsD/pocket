import { handleCalendarGridKeyDown } from './agenda-month-view.js';
import {
  bindHeaderStatusClick,
  bindQuickCardEvents,
  bindToastUndo
} from './chrome-event-bindings.js';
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
  selectCalendarDate,
  stepMonthView
} from './dom-handlers.js';
import {
  closeMoreMenu,
  handleFoldToggle,
  syncMoreMenuDom,
  toggleMoreMenu
} from './extra-handlers.js';
import { requestActionConfirm } from './mobile-ux.js';
import { handleTimeWheelKeyDown } from './pickers.js';
import { handleGlobalSearchInput } from './power-actions.js';
import {
  closeQuickCardWithGuard,
  openQuickCard
} from './quick-card.js';
import { shouldAcceptNavTap } from './gesture-actions.js';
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

function hasOpenContentPicker(ui) {
  return Boolean(ui.composer?.whenOpen || ui.inlineEdit?.mode === 'alarm');
}

function bindContentScroll(ui, content) {
  let lastTop = content.scrollTop || 0;
  content.addEventListener('scroll', () => {
    if (ui.menuOpen) {
      closeMoreMenu(ui);
    }
    const top = content.scrollTop || 0;
    const pickerOpen = hasOpenContentPicker(ui) && Boolean(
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
  content.addEventListener('compositionend', (ev) => {
    handleComposerInput(ui, { target: ev.target, isComposing: false });
  });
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
