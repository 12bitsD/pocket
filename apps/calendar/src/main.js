import '../../../packages/design-system/fonts.css';
import '../../../packages/design-system/terminal.css';

import { createAppStore } from './state/app-store.js';
import { resolveLaunchRoute } from './native/native-alarm-mapper.js';
import {
  attachUpdateProgressListener,
  consumeNativeExtras,
  resolveOpenItemTarget,
  resolveSharedTextDraft
} from './native/native-intents.js';
import { addDaysIso } from './domain/date-time.js';
import { parseUrlBootstrap } from './state/sync-reducer.js';
import {
  renderAgendaView,
  renderMonthView
} from './ui/agenda-month-view.js';
import { bindAppEvents } from './ui/app-event-bindings.js';
import {
  buildAgentDialogHtml,
  buildFeishuDialogHtml,
  openFormDialog
} from './ui/dialogs.js';
import { updateFormDialogDom } from './ui/dialog-handlers.js';
import {
  selectCalendarDate,
  stepCalendarRange
} from './ui/dom-handlers.js';
import {
  isChromeOnlyUpdate,
  reconcileHtml,
  replayEnterAnimation
} from './ui/dom-reconcile.js';
import {
  captureFlipRects,
  playFlipRects,
  resolvePageEnterAnim
} from './ui/flip-motion.js';
import {
  buildInitialUiState,
  closeMoreMenu
} from './ui/extra-handlers.js';
import { syncInlineTimeWheel } from './ui/inline-time-editor.js';
import {
  switchPageExpansion,
  toggleItemExpansion
} from './ui/item-detail.js';
import {
  attachMobileUx,
  handleBrowserPopState,
  notifySyncConflict,
  resetContentScrollOnPageChange,
  runSafely
} from './ui/mobile-ux.js';
import { bindTimeWheel } from './ui/pickers.js';
import { maybeNotifyWebReminder } from './ui/power-actions.js';
import {
  closeQuickCard,
  closeQuickCardWithGuard,
  openQuickCard,
  syncQuickCardDom
} from './ui/quick-card.js';
import { renderSettingsView } from './ui/settings-view.js';
import { buildComponentGalleryHtml } from './ui/component-gallery.js';
import { renderSearchView } from './ui/search-view.js';
import { ensureIconSprite } from './ui/icons.js';
import { syncShellChrome } from './ui/shell-chrome.js';
import { bindGlobalShortcuts } from './ui/shortcuts.js';
import { renderTodoView } from './ui/todo-view.js';

const ITEM_KEY_ATTR = 'data-item-key';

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
  if (state.page === 'agenda') {
    const sent = ui.webNotifiedSet || (ui.webNotifiedSet = new Set());
    const notifCtor = ui.doc.defaultView?.Notification;
    maybeNotifyWebReminder(state, Date.now(), sent, notifCtor);
  }
  const samePage = ui.renderedPage === state.page;
  ui.renderedPage = state.page;
  const prevRects = samePage && !anim ? captureFlipRects(content) : null;
  reconcileHtml(content, renderActivePageHtml(state, ui));
  if (prevRects) {
    playFlipRects(content, prevRects, ui.doc, state);
  }
  syncInlineTimeWheel(ui);
  if (state.page === 'components') {
    bindTimeWheel(content, 'gallery-time', { getValue: () => '08:00' });
  }
  replayEnterAnimation(content, anim);
  flashHighlightedItem(ui, content);
  restoreCollapsedFocus(ui, content);
}

function restoreCollapsedFocus(ui, content) {
  const key = ui.returnFocusItemKey;
  if (!key) {
    return;
  }
  ui.returnFocusItemKey = '';
  const row = [...content.querySelectorAll(`[${ITEM_KEY_ATTR}]`)].find(
    (el) => el.getAttribute(ITEM_KEY_ATTR) === key
  );
  row?.querySelector?.('button')?.focus?.({ preventScroll: true });
}

function flashHighlightedItem(ui, content) {
  const key = ui.highlightItemKey;
  if (!key) {
    return;
  }
  ui.highlightItemKey = '';
  const row = [...content.querySelectorAll(`[${ITEM_KEY_ATTR}]`)].find(
    (el) => el.getAttribute(ITEM_KEY_ATTR) === key ||
      el.getAttribute(ITEM_KEY_ATTR).startsWith(`${key}@`)
  );
  if (!row) {
    return;
  }
  row.classList.add('is-flash');
  row.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  setTimeout(() => row.classList.remove('is-flash'), 1600);
}

function shiftAgendaDay(ui, delta) {
  ui.agendaDayOffset = delta === 0 ? 0 : (ui.agendaDayOffset || 0) + delta;
  if (delta > 0) {
    ui.pendingAnim = 'view-enter-next';
  } else if (delta < 0) {
    ui.pendingAnim = 'view-enter-prev';
  }
  const iso = addDaysIso(ui.store.getState().todayIso, ui.agendaDayOffset);
  ui.store.setViewState({ focusDate: iso });
  renderContentPane(ui, '');
}

function navigateToPage(ui, page, navOpts) {
  if (ui.quickCard) {
    closeQuickCard(ui);
  }
  ui.agendaDayOffset = 0;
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
  switchPageExpansion(ui, page);
  ui.inlineEdit = null;
  if (typeof window !== 'undefined' && window.history) {
    if (navOpts?.replaceHistory) {
      window.history.replaceState?.({ page }, '', `?page=${page}`);
    } else {
      window.history.pushState?.({ page }, '', `?page=${page}`);
    }
  }
  const fromPage = ui.store.getState().page;
  ui.pendingAnim = resolvePageEnterAnim(fromPage, page);
  ui.store.setViewState({ page });
  resetContentScrollOnPageChange(ui.doc, fromPage, page);
  if (page === 'settings') {
    ui.store.refreshAdminSnapshot?.().catch(() => null);
  }
  if (navOpts?.focusTitle) {
    ui.doc.querySelector('#page-title')?.focus?.({ preventScroll: true });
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

export function createCalendarApp(doc, store) {
  ensureIconSprite(doc);
  const ui = buildInitialUiState(doc, store);
  ui.render = () => renderContentPane(ui, '');
  ui.syncQuickCard = () => syncQuickCardDom(ui);
  ui.openModal = (kind, id) => openModalByKind(ui, kind, id);
  ui.navigate = (page) => navigateToPage(ui, page);
  ui.shiftAgendaDay = (delta) => shiftAgendaDay(ui, delta);
  ui.requestCloseQuickCard = () => closeQuickCardWithGuard(ui);
  let lastQcSyncKey = '';
  const onStoreChange = (snapshot, changedKeys) => {
    notifySyncConflict(ui, snapshot);
    renderContentPane(ui, '', changedKeys);
    const qcKey = ui.quickCard
      ? `${ui.quickCard.editId}:${snapshot.todayIso}:${snapshot.mode}`
      : '';
    if (qcKey !== lastQcSyncKey) {
      lastQcSyncKey = qcKey;
      syncQuickCardDom(ui);
    }
  };
  const unsubStore = store.subscribe(onStoreChange);
  bindAppEvents(ui, {
    onNavigate: (page) => navigateToPage(ui, page),
    onOpenModal: (kind, id) => openModalByKind(ui, kind, id)
  });
  bindGlobalShortcuts(ui, (page, navOpts) => navigateToPage(ui, page, navOpts));
  const detachMobile = attachMobileUx(ui, {
    onNavigate: (page) => navigateToPage(ui, page, { replaceHistory: true }),
    onMonthDelta: (delta) => stepCalendarRange(
      ui, delta, ui.prefs.monthExpanded
    ),
    onAgendaDayDelta: (delta) => shiftAgendaDay(ui, delta),
    onPullRefresh: () => runSafely(
      ui,
      ui.store.reconnect?.() || ui.store.refreshAdminSnapshot?.() ||
        Promise.resolve(),
      '已刷新'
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

function openDeepLinkedItem(app, target) {
  if (!target) {
    return;
  }
  if (target.kind === 'todo') {
    navigateToPage(app, 'todo', { replaceHistory: true });
    toggleItemExpansion(app, 'todo', target.id);
    return;
  }
  const ev = app.store.getState().masterEvents.find(
    (e) => String(e.event_id) === target.id
  );
  const date = ev?.event_date || app.store.getState().todayIso;
  navigateToPage(app, 'month', { replaceHistory: true });
  selectCalendarDate(app, date);
  toggleItemExpansion(app, 'event', `${target.id}@${date}`);
}

function applyNativeExtras(app, extras) {
  const shared = resolveSharedTextDraft(extras?.sharedText);
  if (shared) {
    openQuickCard(app, 'todo', null, shared.route);
    if (app.quickCard) {
      app.quickCard.draft.title = shared.title;
      syncQuickCardDom(app);
    }
  }
  openDeepLinkedItem(app, resolveOpenItemTarget(extras));
}

function bindNativeExtras(app, plugin) {
  if (!plugin) {
    return;
  }
  attachUpdateProgressListener(plugin, (pct) => {
    const bar = app.doc.querySelector('#update-progress');
    if (bar) {
      bar.hidden = pct <= 0 || pct >= 100;
      bar.value = pct;
    }
    const meta = app.doc.querySelector('#update-status-meta');
    if (meta && pct > 0 && pct < 100) {
      meta.textContent = `正在下载… ${pct}%`;
    }
  });
  const drain = () => {
    consumeNativeExtras(plugin).then((ex) => applyNativeExtras(app, ex));
  };
  drain();
  globalThis.addEventListener?.('pocket-native-intent', drain);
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
  const plugin = globalThis?.Capacitor?.Plugins?.PocketAlarm;
  bindNativeExtras(app, plugin);
  plugin?.consumeLaunchAction?.().then((res) => {
    openNativeLaunchCard(app, res?.action);
  }).catch(() => null);
  if (hasWin) {
    window.addEventListener('popstate', (ev) => {
      handleBrowserPopState(app, ev.state);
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
