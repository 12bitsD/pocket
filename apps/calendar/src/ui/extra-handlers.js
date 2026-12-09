import { addDaysIso, pad2 } from '../domain/date-time.js';
import {
  requestActionConfirm,
  runSafely,
  showToast
} from './mobile-ux.js';
import { buildMoreMenuHtml, buildMoreMenuSignature } from './underlay.js';

function defaultComposerSlot(todayIso, store) {
  const now = store?.now ? new Date(store.now()) : new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 15) / 10) * 10;
  if (slot >= 1440) {
    return {
      time: '07:30',
      schedule: '明天',
      date: addDaysIso(todayIso, 1)
    };
  }
  return {
    time: `${pad2(Math.floor(slot / 60))}:${pad2(slot % 60)}`,
    schedule: '今天',
    date: todayIso
  };
}

const UI_PREFS_KEY = 'pocket.calendar.ui.v1';

export function getSafeLocalStorage(doc) {
  try {
    return doc?.defaultView?.localStorage ||
      (typeof localStorage !== 'undefined' ? localStorage : null);
  } catch {
    return null;
  }
}

export function loadUiPrefs(storage) {
  let raw = null;
  try {
    raw = JSON.parse(storage?.getItem(UI_PREFS_KEY) || 'null');
  } catch {
    raw = null;
  }
  const dur = [30, 60, 120].includes(Number(raw?.defaultDuration))
    ? Number(raw.defaultDuration)
    : 60;
  const rem = ['none', 'notify', 'alarm'].includes(raw?.defaultReminder)
    ? raw.defaultReminder
    : 'notify';
  return {
    monthExpanded: Boolean(raw?.monthExpanded),
    showDone: Boolean(raw?.showDone),
    defaultDuration: dur,
    defaultReminder: rem,
    weekStart: raw?.weekStart === 'sun' ? 'sun' : 'mon',
    todoSort: ['default', 'created', 'tag'].includes(raw?.todoSort)
      ? raw.todoSort
      : 'default',
    agentMenuOpen: false,
    todoTagFilter: '',
    openFolds: new Set(
      Array.isArray(raw?.openFolds) ? raw.openFolds : ['cloud']
    ),
    closedFolds: new Set()
  };
}

export function saveUiPrefs(storage, prefs) {
  if (!storage || !prefs) {
    return;
  }
  const payload = {
    monthExpanded: Boolean(prefs.monthExpanded),
    showDone: Boolean(prefs.showDone),
    defaultDuration: prefs.defaultDuration || 60,
    defaultReminder: prefs.defaultReminder || 'notify',
    weekStart: prefs.weekStart === 'sun' ? 'sun' : 'mon',
    todoSort: prefs.todoSort || 'default',
    openFolds: [...(prefs.openFolds || [])]
  };
  try {
    storage.setItem(UI_PREFS_KEY, JSON.stringify(payload));
  } catch {
    return;
  }
}

export function buildInitialUiState(doc, store) {
  const initState = store.getState();
  const storage = getSafeLocalStorage(doc);
  const prefs = loadUiPrefs(storage);
  store.setViewState?.({
    defaultDuration: prefs.defaultDuration,
    defaultReminder: prefs.defaultReminder
  });
  return {
    doc,
    store,
    storage,
    editingId: null,
    menuOpen: false,
    expandedItemKey: '',
    pendingConfirm: null,
    inlineEdit: null,
    quickCard: null,
    toastTimer: null,
    undoAction: null,
    pendingAnim: '',
    chromeCache: {
      sub: '',
      status: '',
      navPage: '',
      underlay: null
    },
    prefs,
    composer: {
      target: '@me',
      ...defaultComposerSlot(initState.todayIso, store),
      weeklyDow: 5,
      whenOpen: false,
      expanded: false,
      timeTouched: false,
      text: ''
    },
    render: null,
    openModal: null,
    navigate: null,
    destroy: null
  };
}

export function syncMoreMenuDom(ui) {
  const menu = ui.doc.querySelector('#more-menu');
  const btn = ui.doc.querySelector('#more-button');
  if (!menu) {
    return;
  }
  menu.hidden = !ui.menuOpen;
  const state = ui.store.getState();
  const sig = buildMoreMenuSignature(state, ui.prefs);
  const cache = ui.chromeCache || ui;
  if (ui.menuOpen && cache.moreMenuSig !== sig) {
    cache.moreMenuSig = sig;
    menu.innerHTML = buildMoreMenuHtml(state, ui.prefs);
  }
  btn?.setAttribute('aria-expanded', String(Boolean(ui.menuOpen)));
}

function nextMenuIndex(key, idx, len) {
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return len - 1;
  }
  const step = key === 'ArrowDown' ? 1 : -1;
  return (idx + step + len) % len;
}

export function handleMenuKeyDown(ui, event) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!ui.menuOpen || !keys.includes(event.key)) {
    return false;
  }
  const menu = ui.doc.querySelector('#more-menu');
  const items = [...(menu?.querySelectorAll?.('[role="menuitem"]') || [])]
    .filter((item) => !item.disabled && !item.hidden);
  if (items.length === 0) {
    return false;
  }
  const idx = items.indexOf(event.target);
  const next = nextMenuIndex(event.key, idx, items.length);
  event.preventDefault();
  items[next]?.focus?.();
  return true;
}

export function toggleMoreMenu(ui) {
  ui.menuOpen = !ui.menuOpen;
  syncMoreMenuDom(ui);
}

export function closeMoreMenu(ui) {
  if (!ui.menuOpen) {
    return false;
  }
  ui.menuOpen = false;
  syncMoreMenuDom(ui);
  return true;
}

export function handleFoldToggle(ui, event) {
  const details = event?.target;
  const foldId = details?.dataset?.foldId;
  if (!foldId || !ui.prefs) {
    return;
  }
  if (!ui.prefs.openFolds) {
    ui.prefs.openFolds = new Set();
  }
  if (!ui.prefs.closedFolds) {
    ui.prefs.closedFolds = new Set();
  }
  if (details.open) {
    ui.prefs.openFolds.add(foldId);
    ui.prefs.closedFolds.delete(foldId);
  } else {
    ui.prefs.openFolds.delete(foldId);
    ui.prefs.closedFolds.add(foldId);
  }
  saveUiPrefs(ui.storage, ui.prefs);
}

export function handleFeishuDialogSubmit(ui, fd, trigger, closeFn) {
  const appId = String(fd.get('appId') || '').trim();
  const appSecret = String(fd.get('appSecret') || '').trim();
  const task = ui.store.configureFeishu({ appId, appSecret })
    .then(() => ui.store.startFeishuOAuth());
  runSafely(ui, task, '已保存凭据，请在飞书完成授权', {
    trigger,
    onOk: closeFn
  });
}

function handleFeishuConnectClick(ui, btn) {
  const feishu = (ui.store.getState().integrations || [])
    .find((item) => item.provider === 'feishu');
  if (feishu?.configured) {
    runSafely(
      ui,
      ui.store.startFeishuOAuth(),
      '已打开飞书授权页，完成后自动同步',
      { trigger: btn }
    );
    return;
  }
  ui.openModal('feishu', null);
}

function handleFeishuSyncClick(ui, btn) {
  runSafely(ui, ui.store.syncFeishuNow(), '', {
    trigger: btn,
    onOk: (st) => {
      const msg = `飞书同步完成 · 新增 ${st?.imported || 0} / 更新 ${st?.updated || 0}`;
      showToast(ui, msg);
    }
  });
}

export function handleExtraContentClick(ui, event) {
  const filterBtn = event.target.closest('[data-filter-tag]');
  if (filterBtn) {
    ui.prefs.todoTagFilter = filterBtn.dataset.filterTag || '';
    ui.render();
    return true;
  }
  const connBtn = event.target.closest('[data-feishu-connect]');
  if (connBtn) {
    handleFeishuConnectClick(ui, connBtn);
    return true;
  }
  const syncBtn = event.target.closest('[data-feishu-sync]');
  if (syncBtn) {
    handleFeishuSyncClick(ui, syncBtn);
    return true;
  }
  const unbindBtn = event.target.closest('[data-feishu-unbind]');
  if (unbindBtn) {
    requestActionConfirm(ui, {
      key: 'feishu-unbind',
      title: '解绑飞书日历',
      text: '解绑后停止双向同步，已同步到 Pocket 的日程会保留。',
      run: () => runSafely(ui, ui.store.unbindFeishu(), '已解绑飞书日历', {
        trigger: unbindBtn
      })
    });
    return true;
  }
  return false;
}
