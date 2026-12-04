import { addDaysIso, pad2 } from '../domain/date-time.js';
import { runSafely, showToast } from './mobile-ux.js';
import { buildMoreMenuHtml } from './underlay.js';

function nextDefaultAlarmHhmm() {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const next = (Math.ceil((mins + 5) / 10) * 10) % 1440;
  return `${pad2(Math.floor(next / 60))}:${pad2(next % 60)}`;
}

const UI_PREFS_KEY = 'pocket.calendar.ui.v1';

export function loadUiPrefs(storage) {
  let raw = null;
  try {
    raw = JSON.parse(storage?.getItem(UI_PREFS_KEY) || 'null');
  } catch {
    raw = null;
  }
  return {
    monthExpanded: Boolean(raw?.monthExpanded),
    showDone: Boolean(raw?.showDone),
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
  const storage = doc?.defaultView?.localStorage ||
    (typeof localStorage !== 'undefined' ? localStorage : null);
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
    prefs: loadUiPrefs(storage),
    composer: {
      target: '@me',
      time: nextDefaultAlarmHhmm(),
      schedule: '今天',
      date: addDaysIso(initState.todayIso, 1),
      weeklyDow: 5,
      whenOpen: false,
      expanded: false,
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
  if (menu) {
    menu.hidden = !ui.menuOpen;
    menu.innerHTML = ui.menuOpen
      ? buildMoreMenuHtml(ui.store.getState(), ui.prefs)
      : '';
  }
  btn?.setAttribute('aria-expanded', String(Boolean(ui.menuOpen)));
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
    runSafely(ui, ui.store.unbindFeishu(), '已解绑飞书日历', {
      trigger: unbindBtn
    });
    return true;
  }
  return false;
}
