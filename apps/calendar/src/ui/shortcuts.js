import { closeTopOverlays } from './mobile-ux.js';

const KEY_PAGE_MAP = Object.freeze({
  d: 'agenda',
  m: 'month',
  t: 'todo',
  c: 'settings'
});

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

function focusGlobalSearch(ui, onNavigate) {
  onNavigate('search');
  ui.doc.querySelector('#global-search-input')?.focus();
}

function handlePlainShortcut(ui, key, createBtn, onNavigate) {
  if (key === '/') {
    focusGlobalSearch(ui, onNavigate);
    return true;
  }
  if (KEY_PAGE_MAP[key]) {
    onNavigate(KEY_PAGE_MAP[key]);
    return true;
  }
  if (key === 'n' && !createBtn.hidden) {
    createBtn.click();
    return true;
  }
  if (key === 'b') {
    const cur = ui.doc.body.dataset.theme === 'black' ? 'white' : 'black';
    ui.store.setTheme(cur);
    return true;
  }
  return false;
}

export function bindGlobalShortcuts(ui, onNavigate) {
  const dialog = ui.doc.querySelector('#form-dialog');
  const createBtn = ui.doc.querySelector('#create-button');
  ui.doc.addEventListener('keydown', (event) => {
    if (handleEscapeKey(ui, event)) {
      return;
    }
    const key = event.key.toLowerCase();
    if (hasShortcutModifier(event) && key === 'k') {
      event.preventDefault();
      focusGlobalSearch(ui, onNavigate);
      return;
    }
    if (shouldSkipShortcut(ui, event, dialog)) {
      return;
    }
    if (handlePlainShortcut(ui, key, createBtn, onNavigate)) {
      event.preventDefault();
    }
  });
}
