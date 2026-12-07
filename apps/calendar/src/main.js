import '../../../packages/design-system/fonts.css';
import '../../../packages/design-system/terminal.css';

import { createAppStore } from './state/app-store.js';
import { resolveLaunchRoute } from './native/native-alarm-mapper.js';
import { parseUrlBootstrap } from './state/sync-reducer.js';
import {
  renderAgendaView,
  renderMonthView
} from './ui/agenda-month-view.js';
import {
  buildAgentDialogHtml,
  buildFeishuDialogHtml,
  openFormDialog
} from './ui/dialogs.js';
import {
  buildInitialUiState,
  closeMoreMenu,
  handleFoldToggle,
  syncMoreMenuDom,
  toggleMoreMenu
} from './ui/extra-handlers.js';
import { syncInlineTimeWheel } from './ui/inline-time-editor.js';
import {
  handleDialogClick,
  handleDialogSubmit,
  updateFormDialogDom
} from './ui/dialog-handlers.js';
import { handleComposerFocus } from './ui/composer-handlers.js';
import {
  handleComposerInput,
  handleContentClick,
  handleContentSubmit,
  runSafely,
  stepCalendarRange
} from './ui/dom-handlers.js';
import {
  isChromeOnlyUpdate,
  reconcileHtml,
  replayEnterAnimation
} from './ui/dom-reconcile.js';
import { attachMobileUx, notifySyncConflict } from './ui/mobile-ux.js';
import {
  closeQuickCard,
  handleQuickCardClick,
  handleQuickCardInput,
  handleQuickCardSubmit,
  openQuickCard,
  syncQuickCardDom
} from './ui/quick-card.js';
import { renderSettingsView } from './ui/settings-view.js';
import { buildComponentGalleryHtml } from './ui/component-gallery.js';
import { bindTimeWheel } from './ui/pickers.js';
import { handleGlobalSearchInput } from './ui/power-actions.js';
import { renderSearchView } from './ui/search-view.js';
import { syncShellChrome } from './ui/shell-chrome.js';
import { bindGlobalShortcuts } from './ui/shortcuts.js';
import { renderTodoView } from './ui/todo-view.js';

const DIALOG_FOCUS_SELECTOR = Object.freeze({
  agent: '#ag-id',
  feishu: '#fsh-app-id'
});

function renderActivePageHtml(state, ui) {
  if (state.page === 'month') {
    return renderMonthView(
      state, ui.prefs.monthExpanded, ui.expandedItemKey, ui
    );
  }
  if (state.page === 'todo') {
    return renderTodoView(state, ui.composer, ui.prefs, ui);
  }
  if (state.page === 'settings') {
    return renderSettingsView(state, ui.prefs);
  }
  if (state.page === 'search') {
    return renderSearchView(state, ui.searchQuery || '');
  }
  if (state.page === 'components') {
    return buildComponentGalleryHtml();
  }
  return renderAgendaView(state, undefined, ui.expandedItemKey, ui);
}

function renderContentPane(ui, animateClass, changedKeys) {
  const anim = animateClass || ui.pendingAnim || '';
  ui.pendingAnim = '';
  const state = ui.store.getState();
  syncShellChrome(ui, state);
  if (isChromeOnlyUpdate(changedKeys, state.page)) {
    return;
  }
  const content = ui.doc.querySelector('#content');
  reconcileHtml(content, renderActivePageHtml(state, ui));
  syncInlineTimeWheel(ui);
  if (state.page === 'components') {
    bindTimeWheel(content, 'gallery-time', { getValue: () => '08:00' });
  }
  replayEnterAnimation(content, anim);
}

function navigateToPage(ui, page, navOpts) {
  if (ui.quickCard) {
    closeQuickCard(ui);
  }
  if (page === ui.store.getState().page) {
    closeMoreMenu(ui);
    ui.expandedItemKey = '';
    ui.inlineEdit = null;
    const content = ui.doc.querySelector('#content');
    content?.scrollTo?.({ top: 0, behavior: 'smooth' });
    renderContentPane(ui, '');
    return;
  }
  ui.menuOpen = false;
  ui.expandedItemKey = '';
  ui.inlineEdit = null;
  if (typeof window !== 'undefined' && window.history) {
    if (navOpts?.replaceHistory) {
      window.history.replaceState?.({ page }, '', `?page=${page}`);
    } else {
      window.history.pushState?.({ page }, '', `?page=${page}`);
    }
  }
  ui.pendingAnim = 'view-enter';
  ui.store.setViewState({ page });
  if (page === 'settings') {
    ui.store.refreshAdminSnapshot?.().catch(() => null);
  }
}

function openDialogWith(ui, kind, title, html) {
  if (ui.quickCard) {
    closeQuickCard(ui);
  }
  closeMoreMenu(ui);
  openFormDialog(ui, {
    kind,
    title,
    html,
    focusSel: DIALOG_FOCUS_SELECTOR[kind]
  });
  updateFormDialogDom(ui.doc.querySelector('#active-form'));
}

const MODAL_SPECS = Object.freeze({
  agent: ['agent', '绑定外部 Agent', '编辑外部 Agent', buildAgentDialogHtml],
  feishu: ['feishu', '配置飞书日历', '配置飞书日历', buildFeishuDialogHtml]
});

function openModalByKind(ui, kind, editId) {
  if (kind === 'event' || kind === 'todo') {
    openQuickCard(ui, kind, editId);
    return;
  }
  const [modalKind, createTitle, editTitle, buildHtml] =
    MODAL_SPECS[kind] || MODAL_SPECS.agent;
  ui.editingId = editId || null;
  const title = editId ? editTitle : createTitle;
  openDialogWith(ui, modalKind, title, buildHtml(ui.store.getState(), editId));
}

function bindTopChromeListeners(ui) {
  const doc = ui.doc;
  const store = ui.store;
  doc.querySelector('#bottom-nav').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-page]');
    if (btn) {
      navigateToPage(ui, btn.dataset.page);
    }
  });
  doc.querySelector('#back-button').addEventListener('click', () => {
    navigateToPage(ui, store.getState().lastMainPage);
  });
  doc.querySelector('#create-button').addEventListener('click', () => {
    const kind = store.getState().page === 'todo' ? 'todo' : 'event';
    openModalByKind(ui, kind, null);
  });
  doc.querySelector('#more-button').addEventListener('click', () => {
    toggleMoreMenu(ui);
  });
  doc.querySelector('#more-menu').addEventListener('click', (ev) => {
    handleContentClick(ui, ev);
    ui.menuOpen = false;
    syncMoreMenuDom(ui);
  });
  doc.addEventListener('click', (ev) => {
    if (ui.menuOpen && !ev.target.closest?.('.more-wrap')) {
      closeMoreMenu(ui);
    }
  });
  doc.querySelector('#dialog-close').addEventListener('click', () => {
    doc.querySelector('#form-dialog').close();
  });
}

function bindPaneAndFormEvents(ui) {
  const doc = ui.doc;
  const store = ui.store;
  const content = doc.querySelector('#content');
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
  content.addEventListener('submit', (ev) => handleContentSubmit(ui, ev));
  content.addEventListener('click', (ev) => handleContentClick(ui, ev));
  content.addEventListener('toggle', (ev) => handleFoldToggle(ui, ev), true);
  const form = doc.querySelector('#active-form');
  const syncDom = () => {
    updateFormDialogDom(form);
  };
  form.addEventListener('input', syncDom);
  form.addEventListener('change', syncDom);
  form.addEventListener('click', (ev) => handleDialogClick(ui, ev));
  form.addEventListener('submit', (ev) => handleDialogSubmit(ui, ev));
  const qcLayer = doc.querySelector('#quick-card-layer');
  qcLayer?.addEventListener('click', (ev) => handleQuickCardClick(ui, ev));
  qcLayer?.addEventListener('input', (ev) => handleQuickCardInput(ui, ev));
  qcLayer?.addEventListener('change', (ev) => handleQuickCardInput(ui, ev));
  doc.querySelector('#quick-card')?.addEventListener('submit', (ev) => {
    handleQuickCardSubmit(ui, ev);
  });
  doc.querySelector('#toast')?.addEventListener('click', (ev) => {
    const undoBtn = ev.target.closest?.('[data-toast-undo]');
    if (undoBtn && ui.undoAction) {
      const fn = ui.undoAction;
      ui.undoAction = null;
      const toastEl = doc.querySelector('#toast');
      toastEl?.classList.remove('show', 'interactive');
      runSafely(ui, fn(), '已恢复', { trigger: undoBtn });
    }
  });
}

export function createCalendarApp(doc, store) {
  const ui = buildInitialUiState(doc, store);
  ui.render = () => renderContentPane(ui, '');
  ui.openModal = (kind, id) => openModalByKind(ui, kind, id);
  ui.navigate = (page) => navigateToPage(ui, page);
  let lastQcSyncKey = '';
  const unsubStore = store.subscribe((snapshot, changedKeys) => {
    notifySyncConflict(ui, snapshot);
    renderContentPane(ui, '', changedKeys);
    const qcKey = ui.quickCard
      ? `${ui.quickCard.editId}:${snapshot.todayIso}:${snapshot.mode}`
      : '';
    if (qcKey !== lastQcSyncKey) {
      lastQcSyncKey = qcKey;
      syncQuickCardDom(ui);
    }
  });
  bindTopChromeListeners(ui);
  bindPaneAndFormEvents(ui);
  bindGlobalShortcuts(ui, (page) => navigateToPage(ui, page));
  const detachMobile = attachMobileUx(ui, {
    onNavigate: (page) => navigateToPage(ui, page, { replaceHistory: true }),
    onMonthDelta: (delta) => stepCalendarRange(
      ui, delta, ui.prefs.monthExpanded
    )
  });
  ui.destroy = () => {
    clearTimeout(ui.toastTimer);
    unsubStore();
    detachMobile();
  };
  renderContentPane(ui, '');
  return ui;
}

function openNativeLaunchCard(app, action) {
  const target = resolveLaunchRoute(action);
  if (!app || !target) {
    return;
  }
  const dialog = app.doc.querySelector('#form-dialog');
  if (dialog?.open) {
    dialog.close();
  }
  const mainPages = ['agenda', 'month', 'todo'];
  if (!mainPages.includes(app.store.getState().page)) {
    navigateToPage(app, target.page, { replaceHistory: true });
  }
  openQuickCard(app, target.kind, null, target.route);
}

function bootBrowserApp() {
  if (typeof document === 'undefined' || !document.querySelector('#content')) {
    return;
  }
  const hasWin = typeof window !== 'undefined';
  const rawSearch = hasWin ? window.location.search : '';
  const boot = parseUrlBootstrap(rawSearch);
  let app = null;
  let pendingAction = '';
  const store = createAppStore({
    storage: typeof localStorage !== 'undefined' ? localStorage : null,
    initialQuery: rawSearch,
    onLaunchAction: (action) => {
      pendingAction = action;
      openNativeLaunchCard(app, action);
    }
  });
  app = createCalendarApp(document, store);
  if (hasWin) {
    window.addEventListener('popstate', (ev) => {
      store.setViewState({ page: ev.state?.page || 'agenda' });
    });
    window.history.replaceState(
      { page: boot.page }, '', `?page=${boot.page}`
    );
  }
  if (boot.createKind) {
    const kind = boot.createKind === 'todo' ? 'todo' : 'event';
    openModalByKind(app, kind, null);
  } else if (pendingAction) {
    openNativeLaunchCard(app, pendingAction);
  }
}

bootBrowserApp();
