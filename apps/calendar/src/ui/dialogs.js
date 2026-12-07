import { escapeHtml } from '../domain/date-time.js';
import { buildFeishuDialogHtml } from './settings-sections.js';

export { buildFeishuDialogHtml };

export function shouldAutoFocusDialog(doc) {
  const win = doc?.defaultView;
  if (typeof win?.matchMedia === 'function') {
    return !win.matchMedia('(pointer: coarse)').matches;
  }
  return (win?.innerWidth ?? 1024) >= 600;
}

export function openFormDialog(ui, { kind, title, html, focusSel }) {
  ui.dialogDirty = false;
  const dialog = ui.doc.querySelector('#form-dialog');
  const form = ui.doc.querySelector('#active-form');
  const status = dialog?.querySelector?.('.dialog-status');
  if (status) {
    status.hidden = true;
    status.textContent = '';
  }
  form.dataset.kind = kind;
  ui.doc.querySelector('#dialog-title').textContent = title;
  form.innerHTML = html;
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
    for (const sel of ['.topbar', '#content', '#bottom-nav']) {
      const el = ui.doc.querySelector(sel);
      if (el) {
        el.inert = true;
      }
    }
    dialog.addEventListener('close', () => {
      for (const sel of ['.topbar', '#content', '#bottom-nav']) {
        const el = ui.doc.querySelector(sel);
        if (el) {
          el.inert = false;
        }
      }
    }, { once: true });
  }
  const target = focusSel ? form.querySelector(focusSel) : null;
  if (target && !target.disabled && !target.readOnly &&
      shouldAutoFocusDialog(ui.doc)) {
    target.focus?.();
  }
}

export function buildAgentDialogHtml(state, editAgentId) {
  const existing = editAgentId
    ? state.agents.find((ag) => ag.agent_id === editAgentId)
    : null;
  const idAttr = existing
    ? 'class="readonly-input" readonly aria-readonly="true" tabindex="-1"'
    : '';
  const keyReq = existing ? '' : 'required';
  const keyHint = existing ? '留空则保留现有加密密钥' : 'Bearer 调用密钥';
  const agId = escapeHtml(existing?.agent_id || '@');
  const agName = escapeHtml(existing?.name || '');
  const agUrl = escapeHtml(existing?.endpoint_url || '');
  return `
    <div class="field">
      <label for="ag-id">Agent 标识（@开头）</label>
      <input id="ag-id" name="agentId" placeholder="@work-agent"
        autocapitalize="off" spellcheck="false" autocomplete="off"
        value="${agId}" ${idAttr} required>
    </div>
    <div class="field">
      <label for="ag-name">名称</label>
      <input id="ag-name" name="name" placeholder="主力工作 Agent"
        value="${agName}" required>
    </div>
    <div class="field">
      <label for="ag-url">Webhook 地址</label>
      <input id="ag-url" name="endpointUrl" type="url" inputmode="url"
        autocapitalize="off" spellcheck="false"
        placeholder="https://agent.example.com" value="${agUrl}" required>
    </div>
    <div class="field">
      <label for="ag-key">调用密钥</label>
      <div class="secret-row">
        <input id="ag-key" name="credential" type="password"
          autocapitalize="off" spellcheck="false" autocomplete="off"
          placeholder="${keyHint}" ${keyReq}>
        <button class="cmd-quiet outlined mini" type="button"
          data-toggle-secret="ag-key">显示</button>
      </div>
    </div>
    <button class="btn-block primary" type="submit">保存</button>`;
}
