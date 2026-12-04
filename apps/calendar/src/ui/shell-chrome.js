import { syncMoreMenuDom } from './extra-handlers.js';
import { resolveEffectiveTheme } from './settings-view.js';
import {
  buildTopbarMeta,
  syncBottomNavDom,
  syncUnderlayDom
} from './underlay.js';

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
  statusEl.setAttribute(
    'aria-label', meta.statusText || (meta.statusDot === 'ok' ? '已连接' : '')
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

export function syncShellChrome(ui, state) {
  const meta = buildTopbarMeta({
    ...state,
    monthExpanded: ui.prefs?.monthExpanded
  });
  const prefersDark = Boolean(
    ui.doc?.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')?.matches
  );
  const effectiveTheme = resolveEffectiveTheme(state.theme, prefersDark);
  ui.doc.body.dataset.theme = effectiveTheme;
  if (ui.chromeCache.theme !== effectiveTheme) {
    ui.chromeCache.theme = effectiveTheme;
    const themeMeta = ui.doc.querySelector('#theme-color-meta');
    if (themeMeta) {
      const hex = effectiveTheme === 'black' ? '#171614' : '#f6f2e9';
      themeMeta.setAttribute('content', hex);
    }
    const native = globalThis?.Capacitor?.Plugins?.PocketAlarm;
    native?.setSystemTheme?.({ theme: effectiveTheme }).catch?.(() => {});
  }
  if (state.motionOff) {
    ui.doc.body.dataset.motion = 'off';
  } else {
    delete ui.doc.body.dataset.motion;
  }
  const titleEl = ui.doc.querySelector('#page-title');
  const subEl = ui.doc.querySelector('#page-sub');
  setTextCached(titleEl, ui.chromeCache, 'title', meta.title);
  setTextCached(subEl, ui.chromeCache, 'sub', meta.sub);
  const createBtn = ui.doc.querySelector('#create-button');
  createBtn?.setAttribute('aria-label', '新建日程');
  syncHeaderStatus(ui, meta);
  syncUnderlayDom(ui.doc, ui.chromeCache, state);
  const mainPages = ['agenda', 'month', 'todo'];
  ui.doc.querySelector('#back-button').hidden = mainPages.includes(state.page);
  ui.doc.querySelector('#create-button').hidden = !meta.showCreate;
  ui.doc.querySelector('#more-button').hidden = !meta.showMore;
  syncMoreMenuDom(ui);
  syncBottomNavDom(ui.doc, ui.chromeCache, state.page);
}
