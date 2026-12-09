import { escapeHtml } from '../domain/date-time.js';

function syncDialogStatus(doc, message, visible) {
  const dialog = doc.querySelector('#form-dialog');
  const isOpen = Boolean(dialog?.open || dialog?.hasAttribute?.('open'));
  const box = dialog?.querySelector?.('.dialog-status');
  if (!box || (!isOpen && visible)) {
    return;
  }
  box.textContent = visible ? message : '';
  box.hidden = !visible;
}

function resolveToastParts(el) {
  return {
    text: el.querySelector?.('.toast-text') || el,
    undoBtn: el.querySelector?.('[data-toast-undo]') || null,
    timer: el.querySelector?.('.toast-timer') || null
  };
}

function resetUndoState(ui, parts) {
  ui.undoStack = [];
  ui.undoAction = null;
  if (parts.undoBtn) {
    parts.undoBtn.hidden = true;
  }
  if (parts.timer) {
    parts.timer.hidden = true;
  }
}

function scheduleToastHide(ui, el, duration) {
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    ui.undoStack = [];
    ui.undoAction = null;
    el.classList.remove('show', 'interactive', 'error');
    syncDialogStatus(ui.doc, '', false);
  }, duration);
}

export function showToast(ui, message, opts) {
  const el = ui.doc.querySelector('#toast');
  if (!el) {
    return;
  }
  const parts = resolveToastParts(el);
  resetUndoState(ui, parts);
  el.classList.remove('interactive', 'error');
  const isError = opts?.kind === 'error';
  if (isError) {
    el.classList.add('error');
  }
  parts.text.setAttribute?.('role', isError ? 'alert' : 'status');
  parts.text.textContent = message;
  el.classList.add('show');
  syncDialogStatus(ui.doc, message, true);
  scheduleToastHide(ui, el, opts?.duration ?? (isError ? 4000 : 2200));
}

function consumeUndoStack(ui) {
  const stack = ui.undoStack || [];
  ui.undoStack = [];
  ui.undoAction = null;
  ui.doc.querySelector('#toast')?.classList.remove('show', 'interactive');
  return Promise.all(stack.map((entry) => entry.run())).then(() => {
    if (stack.length > 0) {
      showToast(ui, '已恢复');
    }
  });
}

function replayToastTimer(timer) {
  if (!timer) {
    return;
  }
  timer.hidden = false;
  if (typeof timer.getAnimations !== 'function') {
    return;
  }
  for (const anim of timer.getAnimations() || []) {
    anim.cancel?.();
    anim.play?.();
  }
}

export function showUndoToast(ui, message, onUndo) {
  const el = ui.doc.querySelector('#toast');
  if (!el) {
    return;
  }
  const parts = resolveToastParts(el);
  const stack = ui.undoStack || (ui.undoStack = []);
  stack.push({ message, run: onUndo });
  ui.undoAction = () => consumeUndoStack(ui);
  const label = stack.length === 1 ? message : `已删除 ${stack.length} 项`;
  parts.text.setAttribute?.('role', 'status');
  parts.text.textContent = label;
  if (!parts.undoBtn) {
    el.innerHTML = `<span>${escapeHtml(label)}</span>` +
      '<button class="toast-undo" type="button" data-toast-undo>撤销</button>';
  } else {
    parts.undoBtn.hidden = false;
  }
  el.classList.remove('error');
  el.classList.add('interactive', 'show');
  replayToastTimer(parts.timer);
  scheduleToastHide(ui, el, 4500);
}

export function notifySyncConflict(ui, snapshot) {
  const stamp = snapshot?.lastSyncConflict || 0;
  if (!stamp || ui.seenSyncConflict === stamp) {
    return;
  }
  ui.seenSyncConflict = stamp;
  showToast(ui, '部分离线修改与云端冲突，已恢复为最新数据');
}
