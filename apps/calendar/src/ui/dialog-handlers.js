import { updateFormDialogDom } from './dialog-preview.js';
import { runSafely, toggleSecretInput } from './dom-handlers.js';
import { handleFeishuDialogSubmit } from './extra-handlers.js';

export { updateFormDialogDom };

function closeFormDialog(ui) {
  ui.doc.querySelector('#form-dialog')?.close();
}

export function handleDialogClick(ui, event) {
  const form = ui.doc.querySelector('#active-form');
  const secretBtn = event.target.closest('[data-toggle-secret]');
  if (secretBtn) {
    toggleSecretInput(form, secretBtn);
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
      onOk: () => closeFormDialog(ui),
      trigger: submitBtn
    });
    return;
  }
  if (kind === 'feishu') {
    handleFeishuDialogSubmit(ui, fd, submitBtn, () => closeFormDialog(ui));
  }
}
