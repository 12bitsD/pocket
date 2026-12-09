import {
  renderAgendaView,
  renderMonthView
} from './agenda-month-view.js';
import { buildComponentGalleryHtml } from './component-gallery.js';
import {
  isChromeOnlyUpdate,
  reconcileHtml,
  replayEnterAnimation
} from './dom-reconcile.js';
import { captureFlipRects, playFlipRects } from './flip-motion.js';
import { syncInlineTimeWheel } from './inline-time-editor.js';
import { bindTimeWheel } from './pickers.js';
import { maybeNotifyWebReminder } from './power-actions.js';
import { renderSearchView } from './search-view.js';
import { renderSettingsView } from './settings-view.js';
import { syncShellChrome } from './shell-chrome.js';
import { renderTodoView } from './todo-view.js';

const ITEM_KEY_ATTR = 'data-item-key';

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

function shouldCaptureListFlip(samePage, anim, changedKeys) {
  if (!samePage || anim || !changedKeys) {
    return false;
  }
  return changedKeys.has('todos') || changedKeys.has('masterEvents');
}

export function renderContentPane(ui, animateClass, changedKeys) {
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
    ui.lastAgendaSig = '';
  }
  const samePage = ui.renderedPage === state.page;
  ui.renderedPage = state.page;
  const prevRects = shouldCaptureListFlip(samePage, anim, changedKeys)
    ? captureFlipRects(content)
    : null;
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
