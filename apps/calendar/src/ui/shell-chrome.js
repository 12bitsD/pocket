import { syncMoreMenuDom } from './extra-handlers.js';
import { resolveEffectiveTheme } from './settings-view.js';
import { isTodoActive } from '../domain/todo-model.js';
import {
  PAGE_META,
  buildTopbarMeta,
  syncBottomNavDom,
  syncUnderlayDom
} from './underlay.js';

const MAIN_PAGES = Object.freeze(['agenda', 'month', 'todo']);
const ARIA_LABEL = 'aria-label';

function syncHeaderStatus(ui, meta) {
  const statusEl = ui.doc.querySelector('#header-status');
  if (!statusEl) {
    return;
  }
  const key = `${meta.statusDot}|${meta.statusText}`;
  if (ui.chromeCache.statusKey === key) {
    return;
  }
  ui.chromeCache.statusKey = key;
  statusEl.hidden = !meta.statusDot && !meta.statusText;
  const clickable = meta.statusText.includes('待同步');
  if (clickable) {
    statusEl.setAttribute('role', 'button');
    statusEl.setAttribute('tabindex', '0');
  } else {
    statusEl.removeAttribute?.('role');
    statusEl.removeAttribute?.('tabindex');
  }
  statusEl.setAttribute(
    ARIA_LABEL, meta.statusText || (meta.statusDot === 'ok' ? '已连接' : '')
  );
  statusEl.innerHTML = meta.statusDot || meta.statusText
    ? `<i class="dot ${meta.statusDot}"></i>${meta.statusText}`
    : '';
}

function setTextCached(el, cache, key, text) {
  if (!el || cache[key] === text) {
    return;
  }
  cache[key] = text;
  el.textContent = text;
}

function bindSystemThemeChange(ui, mq) {
  if (!mq?.addEventListener || ui.chromeCache.themeMqBound) {
    return;
  }
  ui.chromeCache.themeMqBound = true;
  mq.addEventListener('change', (ev) => {
    const pref = ui.chromeCache.themePref || 'auto';
    if (pref === 'auto') {
      ui.doc.body.dataset.theme = ev.matches ? 'black' : 'white';
    }
  });
}

function syncThemeChrome(ui, state) {
  const win = ui.doc?.defaultView;
  const mq = win?.matchMedia?.('(prefers-color-scheme: dark)');
  ui.chromeCache.themePref = state.theme;
  bindSystemThemeChange(ui, mq);
  const theme = resolveEffectiveTheme(state.theme, Boolean(mq?.matches));
  ui.doc.body.dataset.theme = theme;
  if (ui.chromeCache.theme !== theme) {
    ui.chromeCache.theme = theme;
    const hex = theme === 'black' ? '#171614' : '#f6f2e9';
    ui.doc.querySelector('#theme-color-meta')?.setAttribute('content', hex);
    const native = globalThis?.Capacitor?.Plugins?.PocketAlarm;
    native?.setSystemTheme?.({ theme }).catch?.(() => {});
  }
  if (state.motionOff) {
    ui.doc.body.dataset.motion = 'off';
  } else {
    delete ui.doc.body.dataset.motion;
  }
}

function syncDocumentTitle(ui, pageTitle) {
  const next = `${pageTitle} · Pocket Calendar`;
  const host = typeof ui.doc.title === 'string' ? ui.doc : ui.doc.defaultView;
  if (host && 'title' in host && host.title !== next) {
    host.title = next;
  }
}

function syncBackButton(ui, state, isMain) {
  const btn = ui.doc.querySelector('#back-button');
  if (!btn) {
    return;
  }
  btn.hidden = isMain;
  const target = state.lastMainPage || 'agenda';
  const targetLabel = PAGE_META[target]?.[0] || '今日';
  btn.setAttribute(ARIA_LABEL, `返回${targetLabel}`);
  const span = btn.querySelector?.('span');
  if (span) {
    span.textContent = targetLabel;
  }
}

function syncTodoPermWarning(ui, state) {
  const perms = state.nativePermissions;
  const missing = Boolean(perms) &&
    (!perms.exactAlarm || !perms.notifications || !perms.fullScreenIntent);
  const hasMe = (state.todos || []).some(
    (t) => t.assignee === '@me' && isTodoActive(t)
  );
  const warn = missing && hasMe;
  const nav = ui.doc.querySelector('#bottom-nav');
  for (const btn of nav?.querySelectorAll?.('[data-page]') || []) {
    if (btn.dataset.page === 'todo') {
      if (warn) {
        btn.setAttribute('data-perm-warn', 'true');
      } else {
        btn.removeAttribute('data-perm-warn');
      }
    }
  }
}

function syncTopActions(ui, state, meta) {
  const isMain = MAIN_PAGES.includes(state.page);
  const createBtn = ui.doc.querySelector('#create-button');
  const qcOpen = Boolean(ui.quickCard);
  let label = state.page === 'todo' ? '新建待办' : '新建日程';
  if (qcOpen) {
    label = '关闭新建';
  }
  createBtn?.setAttribute(ARIA_LABEL, label);
  createBtn?.setAttribute('aria-expanded', String(qcOpen));
  if (createBtn?.dataset) {
    createBtn.dataset.qcOpen = String(qcOpen);
  }
  createBtn?.setAttribute('aria-keyshortcuts', 'n');
  const btnLabel = ui.doc.querySelector('#create-button-label');
  setTextCached(btnLabel, ui.chromeCache, 'createLabel', qcOpen ? '关闭' : '新建');
  syncBackButton(ui, state, isMain);
  createBtn.hidden = !meta.showCreate;
  ui.doc.querySelector('#more-button').hidden = !meta.showMore;
  return isMain;
}

export function syncShellChrome(ui, state) {
  const meta = buildTopbarMeta({
    ...state,
    monthExpanded: ui.prefs?.monthExpanded
  });
  syncThemeChrome(ui, state);
  const titleEl = ui.doc.querySelector('#page-title');
  const subEl = ui.doc.querySelector('#page-sub');
  setTextCached(titleEl, ui.chromeCache, 'title', meta.title);
  setTextCached(subEl, ui.chromeCache, 'sub', meta.sub);
  syncDocumentTitle(ui, meta.title);
  const isMain = syncTopActions(ui, state, meta);
  syncHeaderStatus(ui, meta);
  syncUnderlayDom(ui.doc, ui.chromeCache, state);
  syncMoreMenuDom(ui);
  syncBottomNavDom(
    ui.doc,
    ui.chromeCache,
    isMain ? state.page : '',
    isMain ? '' : (state.lastMainPage || 'agenda')
  );
  syncTodoPermWarning(ui, state);
}
