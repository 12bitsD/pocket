import { escapeHtml } from '../domain/date-time.js';

function updateAgentPreviewDom(form, box) {
  const id = form.querySelector('#ag-id')?.value || '@agent';
  const url = form.querySelector('#ag-url')?.value || 'https://...';
  box.innerHTML = `<b>$</b> agent.set ${escapeHtml(id)} ` +
    `--url ${escapeHtml(url)}`;
}

export function updateFormDialogDom(form) {
  const box = form.querySelector('#cli-preview');
  if (!box) {
    return;
  }
  if (form.dataset.kind === 'agent') {
    updateAgentPreviewDom(form, box);
  }
}
