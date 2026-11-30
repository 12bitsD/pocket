import '@fontsource/ibm-plex-mono/latin-300.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '../../../packages/design-system/terminal.css';

import { createAppStore } from './state/app-store.js';
import { parseUrlBootstrap } from './state/sync-reducer.js';
import {
  renderAgendaView,
  renderMonthView
} from './ui/agenda-month-view.js';
import {
  buildAgentDialogHtml,
  buildEventDialogHtml,
  buildFeishuDialogHtml,
  buildTodoDialogHtml
} from './ui/dialogs.js';
import {
  attachPairDeepLinkHandler,
  buildInitialUiState,
  closeMoreMenu,
  handleFoldToggle,
  syncMoreMenuDom,
  toggleMoreMenu
} from './ui/extra-handlers.js';
import {
  handleDialogClick,
  handleDialogSubmit,
  syncEventEndOnStartEdit,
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
  attachMobileUx,
  captureActiveInputFocus,
  closeTopOverlays,
  restoreActiveInputFocus
} from './ui/mobile-ux.js';
import {
  closeQuickCard,
  handleQuickCardClick,
  handleQuickCardInput,
  handleQuickCardSubmit,
  openQuickCard,
  syncQuickCardDom
} from './ui/quick-card.js';
import { renderSettingsView } from './ui/settings-view.js';
import { renderTodoView } from './ui/todo-view.js';
import {
  buildTopbarMeta,
  syncBottomNavDom,
  syncUnderlayDom
} from './ui/underlay.js';

const KEY_PAGE_MAP = Object.freeze({
  d: 'agenda',
  m: 'month',
  t: 'todo',
  c: 'settings'
});

const DIALOG_FOCUS_SELECTOR = Object.freeze({
  event: '#ev-title',
  todo: '#td-text',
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
  return renderAgendaView(state, undefined, ui.expandedItemKey, ui);
}

function syncHeaderStatus(ui, meta) {
  const statusEl = ui.doc.querySelector('#header-status');
  if (!statusEl) {
    return;
  }
  statusEl.hidden = !meta.statusText;
  statusEl.innerHTML = meta.statusText
    ? `<i class="dot ${meta.statusDot}"></i>${meta.statusText}`
    : '';
}

function syncShellChrome(ui, state) {
  const meta = buildTopbarMeta(state);
  ui.doc.body.dataset.theme = state.theme;
  if (ui.chromeCache.theme !== state.theme) {
    ui.chromeCache.theme = state.theme;
    const themeMeta = ui.doc.querySelector('#theme-color-meta');
    if (themeMeta) {
      const hex = state.theme === 'black' ? '#171614' : '#f6f2e9';
      themeMeta.setAttribute('content', hex);
    }
    const native = globalThis?.Capacitor?.Plugins?.PocketAlarm;
    native?.setSystemTheme?.({ theme: state.theme }).catch?.(() => {});
  }
  if (state.motionOff) {
    ui.doc.body.dataset.motion = 'off';
  } else {
    delete ui.doc.body.dataset.motion;
  }
  ui.doc.querySelector('#page-title').textContent = meta.title;
  ui.doc.querySelector('#page-sub').textContent = meta.sub;
  syncHeaderStatus(ui, meta);
  syncUnderlayDom(ui.doc, ui.chromeCache, state);
  ui.doc.querySelector('#back-button').hidden = state.page !== 'settings';
  ui.doc.querySelector('#create-button').hidden = !meta.showCreate;
  ui.doc.querySelector('#more-button').hidden = !meta.showMore;
  syncMoreMenuDom(ui);
  syncBottomNavDom(ui.doc, ui.chromeCache, state.page);
}

function renderContentPane(ui, animateClass) {
  const anim = animateClass || ui.pendingAnim || '';
  ui.pendingAnim = '';
  const state = ui.store.getState();
  syncShellChrome(ui, state);
  const content = ui.doc.querySelector('#content');
  const focusSnap = captureActiveInputFocus(ui.doc, content);
  content.innerHTML = renderActivePageHtml(state, ui);
  restoreActiveInputFocus(ui.doc, focusSnap);
  if (anim) {
    content.classList.remove(anim);
    void content.offsetWidth;
    content.classList.add(anim);
  }
}

function navigateToPage(ui, page, navOpts) {
  if (ui.quickCard) {
    closeQuickCard(ui);
  }
  if (page === ui.store.getState().page) {
    closeMoreMenu(ui);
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
  const dialog = ui.doc.querySelector('#form-dialog');
  const form = ui.doc.querySelector('#active-form');
  form.dataset.kind = kind;
  ui.doc.querySelector('#dialog-title').textContent = title;
  form.innerHTML = html;
  updateFormDialogDom(form, ui.store.getState().todayIso);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  const focusSel = DIALOG_FOCUS_SELECTOR[kind];
  const target = focusSel ? form.querySelector(focusSel) : null;
  if (target && !target.disabled && !target.readOnly) {
    target.focus?.();
  }
}

const MODAL_SPECS = Object.freeze({
  todo: ['todo', '新建 Todo', '编辑 Todo 与唤醒对象', buildTodoDialogHtml],
  agent: ['agent', '绑定外部 Agent', '编辑外部 Agent', buildAgentDialogHtml],
  feishu: ['feishu', '配置飞书日历', '配置飞书日历', buildFeishuDialogHtml],
  event: ['event', '新建日程', '编辑日程', buildEventDialogHtml]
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

function hasShortcutModifier(event) {
  return Boolean(
    event.metaKey || event.ctrlKey || event.altKey || event.isComposing
  );
}

function handleEscapeKey(ui, event) {
  if (event.key !== 'Escape' || !closeTopOverlays(ui)) {
    return false;
  }
  event.preventDefault();
  return true;
}

function shouldSkipShortcut(ui, event, dialog) {
  const fieldSel = 'input, select, textarea, [contenteditable]';
  return hasShortcutModifier(event) ||
    Boolean(event.target.closest?.(fieldSel)) ||
    Boolean(dialog.open || ui.quickCard);
}

function bindGlobalShortcuts(ui) {
  const dialog = ui.doc.querySelector('#form-dialog');
  const createBtn = ui.doc.querySelector('#create-button');
  ui.doc.addEventListener('keydown', (event) => {
    if (handleEscapeKey(ui, event)) {
      return;
    }
    if (shouldSkipShortcut(ui, event, dialog)) {
      return;
    }
    const key = event.key.toLowerCase();
    if (KEY_PAGE_MAP[key]) {
      event.preventDefault();
      navigateToPage(ui, KEY_PAGE_MAP[key]);
      return;
    }
    if (key === 'n' && !createBtn.hidden) {
      event.preventDefault();
      createBtn.click();
      return;
    }
    if (key === 'b') {
      event.preventDefault();
      const next = ui.store.getState().theme === 'black' ? 'white' : 'black';
      ui.store.setTheme(next);
    }
  });
}

function bindPaneAndFormEvents(ui) {
  const doc = ui.doc;
  const store = ui.store;
  const content = doc.querySelector('#content');
  content.addEventListener('input', (ev) => handleComposerInput(ui, ev));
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
  const syncDom = (ev) => {
    syncEventEndOnStartEdit(form, ev);
    updateFormDialogDom(form, store.getState().todayIso);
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
  const unsubStore = store.subscribe(() => {
    renderContentPane(ui, '');
    syncQuickCardDom(ui);
  });
  bindTopChromeListeners(ui);
  bindPaneAndFormEvents(ui);
  bindGlobalShortcuts(ui);
  attachPairDeepLinkHandler(ui);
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

function bootBrowserApp() {
  if (typeof document === 'undefined' || !document.querySelector('#content')) {
    return;
  }
  const hasWin = typeof window !== 'undefined';
  const rawSearch = hasWin ? window.location.search : '';
  const boot = parseUrlBootstrap(rawSearch);
  const store = createAppStore({
    storage: typeof localStorage !== 'undefined' ? localStorage : null,
    initialQuery: rawSearch
  });
  const app = createCalendarApp(document, store);
  if (hasWin) {
    window.addEventListener('popstate', (ev) => {
      store.setViewState({ page: ev.state?.page || 'agenda' });
    });
    if (!boot.cloudUrl && !boot.token) {
      window.history.replaceState(
        { page: boot.page }, '', `?page=${boot.page}`
      );
    }
  }
  if (boot.createKind) {
    const kind = boot.createKind === 'todo' ? 'todo' : 'event';
    openModalByKind(app, kind, null);
  }
}

bootBrowserApp();
