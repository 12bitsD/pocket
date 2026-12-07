import { escapeHtml } from '../domain/date-time.js';

function formatSyncShortTime(iso) {
  if (!iso) {
    return '尚未同步';
  }
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return '已同步';
  }
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `上次同步 ${hh}:${mm}`;
}

export function isFeishuAuthExpired(feishu) {
  return !feishu?.connected &&
    /expired|401|invalid_grant|token/i.test(String(feishu?.last_error || ''));
}

function feishuStatusView(feishu) {
  if (feishu?.connected) {
    const when = formatSyncShortTime(feishu.last_synced_at);
    const count = feishu.event_count || 0;
    return {
      dotCls: 'ok',
      metaText: `${when} · ${count} 条日程 · 每 5 分钟双向同步`
    };
  }
  if (isFeishuAuthExpired(feishu)) {
    return { dotCls: 'mark', metaText: '飞书授权已过期，请重新授权' };
  }
  if (feishu?.last_error) {
    return { dotCls: 'mark', metaText: feishu.last_error };
  }
  const fallback = '需先连接云端，由服务端 OAuth 双向同步';
  return { dotCls: 'off', metaText: fallback };
}

function buildFeishuRowHtml(feishu, connectedCloud) {
  const bound = Boolean(feishu?.connected);
  const { dotCls, metaText } = feishuStatusView(feishu);
  let bindLabel = '配置并绑定';
  if (feishu?.configured) {
    bindLabel = '一键授权飞书';
  }
  if (isFeishuAuthExpired(feishu)) {
    bindLabel = '重新授权';
  }
  const actions = bound
    ? '<button class="cmd-quiet outlined mini" type="button" ' +
        'data-feishu-sync>立即同步</button>' +
      '<button class="cmd-quiet mini" type="button" ' +
        'data-feishu-unbind>解绑</button>'
    : `<button class="cmd-quiet outlined mini" type="button" ` +
      `${connectedCloud ? '' : 'disabled title="需先连接云端"'} ` +
      `data-feishu-connect>${bindLabel}</button>`;
  return `<div class="row compact">
    <span>
      <span class="row-title">
        <i class="dot ${dotCls}" aria-hidden="true"></i> 飞书日历（双向同步）
      </span>
      <span class="row-meta">${escapeHtml(metaText)}</span>
    </span>
    <div class="inline-actions">${actions}</div>
  </div>`;
}

export function buildExternalCalendarsFoldHtml(state, openFolds) {
  const integrations = state.integrations || [];
  const feishu = integrations.find((i) => i.provider === 'feishu') || null;
  const connectedCloud = state.mode === 'cloud' &&
    state.connectionStatus !== 'revoked';
  const badge = feishu?.connected
    ? '<span class="fold-badge"><i class="dot ok"></i>飞书已连接</span>'
    : '<span class="fold-badge">未绑定</span>';
  const openAttr = openFolds?.has('sync') ? 'open' : '';
  const note = '<p class="row-meta fold-note">' +
    '关联手机本地日历与 CalDAV 订阅在路线图中，上线后在此开启。</p>';
  return `<details class="fold" data-fold-id="sync" ${openAttr}>
    <summary><span>外部日历同步</span>${badge}</summary>
    <div class="rows fold-body">
      ${buildFeishuRowHtml(feishu, connectedCloud)}
    </div>
    ${note}
  </details>`;
}

export function buildFeishuDialogHtml(state) {
  const feishu = (state.integrations || [])
    .find((i) => i.provider === 'feishu');
  const appId = escapeHtml(feishu?.app_id || '');
  const secPlaceholder = feishu?.configured
    ? '留空则保留服务端已加密密钥'
    : '输入飞书自建应用 App Secret';
  const secReq = feishu?.configured ? '' : 'required';
  return `
    <p class="row-meta">
      配置飞书开放平台自建应用凭据后，将由 Pocket Cloud 后端加密保管并定时双向同步。
    </p>
    <details class="fold guide-fold">
      <summary>配置指引</summary>
      <ol class="guide-steps">
        <li>在飞书开放平台创建「企业自建应用」，获取 App ID 与 App Secret。</li>
        <li>在权限管理中开通「日历读写」相关权限并发布版本。</li>
        <li>将安全设置中的重定向 URL 填为你的云端地址 /v1/integrations/feishu/callback。</li>
      </ol>
    </details>
    <div class="field">
      <label for="fsh-app-id">飞书 App ID</label>
      <input id="fsh-app-id" name="appId" placeholder="cli_xxxxxxxx"
        autocapitalize="off" spellcheck="false" autocomplete="off"
        value="${appId}" required>
    </div>
    <div class="field">
      <label for="fsh-app-secret">飞书 App Secret</label>
      <div class="secret-row">
        <input id="fsh-app-secret" name="appSecret" type="password"
          autocapitalize="off" spellcheck="false" autocomplete="off"
          placeholder="${secPlaceholder}" ${secReq}>
        <button class="cmd-quiet outlined mini" type="button"
          data-toggle-secret="fsh-app-secret">显示</button>
      </div>
    </div>
    <button class="btn-block primary" type="submit">保存并一键授权飞书</button>`;
}
