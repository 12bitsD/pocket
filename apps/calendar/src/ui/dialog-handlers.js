import { updateFormDialogDom } from './dialog-preview.js';
import { closeFormDialog } from './dialogs.js';
import { runSafely, toggleSecretInput } from './dom-handlers.js';
import { handleFeishuDialogSubmit } from './extra-handlers.js';
import { requestActionConfirm } from './mobile-ux.js';
import { buildPendingQueueDialogHtml } from './sync-honesty.js';

export { updateFormDialogDom };

function closeDialogAfterSave(ui) {
  ui.dialogDirty = false;
  closeFormDialog(ui.doc);
}

export function normalizeAgentHandle(raw) {
  const body = String(raw || '')
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-');
  return body ? `@${body}` : '';
}

export function handleDialogInput(ui, event) {
  ui.dialogDirty = true;
  const el = event.target;
  if (el?.id !== 'ag-id' || el.readOnly || event.isComposing) {
    return;
  }
  const next = normalizeAgentHandle(el.value);
  if (next === el.value) {
    return;
  }
  const cursor = el.selectionStart ?? next.length;
  const removed = el.value.length - next.length;
  el.value = next;
  const pos = Math.max(0, Math.min(next.length, cursor - removed));
  el.setSelectionRange?.(pos, pos);
}

function dropQueuedAndRefreshDialog(ui, entityType, entityId) {
  ui.store.dropQueuedItem(entityType, entityId);
  const q = ui.store.getState().offlineQueue;
  const remaining = (q?.mutations?.length || 0) + (q?.receipts?.length || 0);
  if (remaining === 0) {
    closeDialogAfterSave(ui);
    return;
  }
  ui.doc.querySelector('#active-form').innerHTML =
    buildPendingQueueDialogHtml(ui.store.getState());
}

function confirmDropQueued(ui, rawKey) {
  const sep = rawKey.indexOf(':');
  if (sep <= 0) {
    return;
  }
  const entityType = rawKey.slice(0, sep);
  const entityId = rawKey.slice(sep + 1);
  requestActionConfirm(ui, {
    key: 'drop-queued-item',
    title: '移除此项待同步更改？',
    text: '移除后该本机更改不再重放，联网后将以云端数据为准。',
    run: () => dropQueuedAndRefreshDialog(ui, entityType, entityId)
  });
}

export function handleDialogClick(ui, event) {
  const form = ui.doc.querySelector('#active-form');
  const secretBtn = event.target.closest('[data-toggle-secret]');
  if (secretBtn) {
    toggleSecretInput(form, secretBtn);
  }
  const dropBtn = event.target.closest('[data-drop-queued]');
  if (dropBtn) {
    confirmDropQueued(ui, dropBtn.dataset.dropQueued || '');
  }
}

export function handleDialogSubmit(ui, event) {
  event.preventDefault();
  const form = ui.doc.querySelector('#active-form');
  const submitBtn = form.querySelector('button[type="submit"]');
  const fd = new FormData(form);
  const kind = form.dataset.kind;
  if (kind === 'agent') {
    const call = ui.store.saveAgent({
      agentId: fd.get('agentId'),
      name: fd.get('name'),
      endpointUrl: fd.get('endpointUrl'),
      credential: fd.get('credential')
    });
    runSafely(ui, call, 'Agent 配置已保存', {
      onOk: () => closeDialogAfterSave(ui),
      trigger: submitBtn
    });
    return;
  }
  if (kind === 'feishu') {
    handleFeishuDialogSubmit(ui, fd, submitBtn, () => closeDialogAfterSave(ui));
  }
}
