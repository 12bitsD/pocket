import '../../../packages/design-system/fonts.css';
import '../../../packages/design-system/terminal.css';

import { createAppStore } from './state/app-store.js';
import { resolveLaunchRoute } from './native/native-alarm-mapper.js';
import { bindNativeSafeArea } from './native/safe-area.js';
import {
  attachUpdateProgressListener,
  consumeNativeExtras,
  resolveOpenItemTarget,
  resolveSharedTextDraft
} from './native/native-intents.js';
import { addDaysIso } from './domain/date-time.js';
import { parseUrlBootstrap } from './state/sync-reducer.js';
import { bindAppEvents } from './ui/app-event-bindings.js';
import { renderContentPane } from './ui/content-renderer.js';
import {
  buildAgentDialogHtml,
  buildFeishuDialogHtml,
  closeFormDialog,
  openFormDialog
} from './ui/dialogs.js';
import { updateFormDialogDom } from './ui/dialog-handlers.js';
import {
  selectCalendarDate,
  stepCalendarRange
} from './ui/dom-handlers.js';
import { resolvePageEnterAnim } from './ui/flip-motion.js';
import {
  buildInitialUiState,
  closeMoreMenu,
  getSafeLocalStorage
} from './ui/extra-handlers.js';
import { ensureIconSprite } from './ui/icons.js';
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
import {
  closeQuickCard,
  closeQuickCardWithGuard,
  openQuickCard,
  syncQuickCardDom
} from './ui/quick-card.js';
import { bindGlobalShortcuts } from './ui/shortcuts.js';

const DIALOG_FOCUS_SELECTOR = Object.freeze({
  agent: '#ag-id',
  feishu: '#fsh-app-id'
});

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
    if (page === 'agenda') {
      ui.store.setViewState({ focusDate: ui.store.getState().todayIso });
    }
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

function buildMobileHooks(ui) {
  return {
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
  };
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
  const detachMobile = attachMobileUx(ui, buildMobileHooks(ui));
  ui.destroy = () => {
    clearTimeout(ui.toastTimer);
    clearTimeout(ui.searchTimer);
    ui.detachNative?.();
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
  closeFormDialog(app.doc);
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

function syncUpdateProgressDom(app, pct) {
  const bar = app.doc.querySelector('#update-progress');
  if (bar) {
    bar.hidden = pct <= 0 || pct >= 100;
    bar.value = pct;
  }
  const meta = app.doc.querySelector('#update-status-meta');
  if (meta && pct > 0 && pct < 100) {
    meta.textContent = `正在下载… ${pct}%`;
  }
}

function bindNativeExtras(app, plugin) {
  if (!plugin) {
    return () => {};
  }
  const detachProgress = attachUpdateProgressListener(plugin, (pct) => {
    syncUpdateProgressDom(app, pct);
  });
  const drain = () => {
    consumeNativeExtras(plugin).then((ex) => applyNativeExtras(app, ex));
  };
  drain();
  globalThis.addEventListener?.('pocket-native-intent', drain);
  return () => {
    detachProgress?.();
    globalThis.removeEventListener?.('pocket-native-intent', drain);
  };
}

function bootBrowserApp() {
  if (typeof document === 'undefined' || !document.querySelector('#content')) {
    return;
  }
  const hasWin = typeof window !== 'undefined';
  bindNativeSafeArea(
    document,
    globalThis?.Capacitor?.Plugins?.PocketSurface,
    hasWin ? window : null
  );
  const rawSearch = hasWin ? window.location.search : '';
  const boot = parseUrlBootstrap(rawSearch);
  let app = null;
  let pendingAction = '';
  const store = createAppStore({
    storage: getSafeLocalStorage(hasWin ? document : null),
    initialQuery: rawSearch,
    onLaunchAction: (action) => {
      pendingAction = action;
      openNativeLaunchCard(app, action);
    }
  });
  app = createCalendarApp(document, store);
  const plugin = globalThis?.Capacitor?.Plugins?.PocketAlarm;
  app.detachNative = bindNativeExtras(app, plugin);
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
