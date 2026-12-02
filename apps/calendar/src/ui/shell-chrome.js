import { syncMoreMenuDom } from './extra-handlers.js';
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
  statusEl.hidden = !meta.statusText;
  statusEl.innerHTML = meta.statusText
    ? `<i class="dot ${meta.statusDot}"></i>${meta.statusText}`
    : '';
}

export function syncShellChrome(ui, state) {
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
