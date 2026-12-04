import { escapeHtml } from '../domain/date-time.js';

const PERMISSION_ITEMS = Object.freeze([
  Object.freeze(['exactAlarm', '精确闹钟', '整点准时触发，不被系统省电延迟']),
  Object.freeze(['notifications', '通知与铃声', '在通知栏与锁屏显示提醒横幅']),
  Object.freeze(['fullScreenIntent', '锁屏全屏唤醒', '响铃时直接点亮屏幕显示操作']),
  Object.freeze([
    'batteryOptimization',
    '忽略电池优化',
    '加入系统后台白名单，防止断网休眠'
  ])
]);

export function formatEndpointHost(rawUrl) {
  const src = String(rawUrl || '').trim();
  if (!src) {
    return '';
  }
  try {
    const u = new URL(src.includes('://') ? src : `https://${src}`);
    return u.host || src.split('/')[0];
  } catch {
    return src.split('/')[0].split('?')[0];
  }
}

function buildPermissionRowHtml(perms, item) {
  const [key, label, hint] = item;
  const ready = Boolean(perms[key]);
  const btnText = ready ? '已就绪' : '去开启';
  const aria = escapeHtml(`${btnText}：${label}`);
  return `<div class="row compact">
    <span>
      <span class="row-title">${label}</span>
      <span class="row-meta">${hint}</span>
    </span>
    <div class="inline-actions">
      <span class="receipt-code">` +
        `<i class="dot ${ready ? 'ok' : 'mark'}" aria-hidden="true"></i>` +
        `${ready ? '已就绪' : '待开启'}</span>
      <button class="cmd-quiet outlined mini" type="button"
        aria-label="${aria}" data-perm-jump="${key}"` +
        `${ready ? ' disabled' : ''}>${btnText}</button>
    </div>
  </div>`;
}

export function buildPermissionsCardHtml(perms, openFolds) {
  if (!perms) {
    return '';
  }
  const readyCount = PERMISSION_ITEMS.filter(([k]) => Boolean(perms[k])).length;
  const allReady = readyCount === PERMISSION_ITEMS.length;
  const badgeText = allReady ? '全部就绪' : `${readyCount}/4 已就绪`;
  const rowsHtml = PERMISSION_ITEMS
    .map((item) => buildPermissionRowHtml(perms, item))
    .join('');
  const openAttr = openFolds?.has('perms') ? 'open' : '';
  return `<details class="fold" data-fold-id="perms" ${openAttr}>
    <summary>
      <span>设备闹钟权限 (4)</span>
      <span class="fold-badge">` +
        `<i class="dot ${allReady ? 'ok' : 'mark'}"></i>${badgeText}</span>
    </summary>
    <div class="stack-sm fold-body">
      <div class="rows" role="group" aria-label="设备闹钟权限自检">
        ${rowsHtml}
      </div>
      <p class="row-meta">
        ColorOS / OPPO 提示：请在系统设置中允许 Pocket
        「自启动」与「后台弹出界面」，防止锁屏后闹钟被后台冻结。
      </p>
      <div class="inline-actions">
        <button class="cmd-quiet outlined mini" type="button"
          data-perm-test-ring>测试响铃</button>
        <button class="cmd-quiet outlined mini" type="button"
          aria-label="重新自检设备响铃权限" data-perm-refresh>重新自检</button>
      </div>
    </div>
  </details>`;
}

function buildAgentRowHtml(ag, canAdmin) {
  const inactive = ag.active === false;
  const statusText = inactive ? '已停用' : '已启用';
  const id = escapeHtml(ag.agent_id);
  const host = formatEndpointHost(ag.endpoint_url);
  const urlText = escapeHtml(host || '未配置地址');
  const revokeBtn = inactive || !canAdmin
    ? ''
    : `<button class="cmd-quiet mini danger" type="button" ` +
      `data-revoke-agent="${id}">停用</button>`;
  return `<div class="row compact${inactive ? ' past' : ''}">
    <span>
      <span class="row-title"><b>${id}</b> · ${escapeHtml(ag.name)}</span>
      <span class="row-meta">${urlText} · ${statusText}</span>
    </span>
    <div class="inline-actions">
      <button class="cmd-quiet outlined mini" type="button"
        data-edit-agent="${id}">编辑</button>
      ${revokeBtn}
    </div>
  </div>`;
}

export function buildAgentsSectionHtml(state, canAdmin) {
  if (state.agents.length === 0) {
    return '<div class="empty unboxed">尚未绑定外部 Agent<br>' +
      '<button class="cmd-quiet outlined mini" type="button" ' +
      'data-open-agent>+ 绑定首个 Agent</button></div>';
  }
  const rows = state.agents
    .map((ag) => buildAgentRowHtml(ag, canAdmin))
    .join('');
  return `<div class="rows">${rows}</div>`;
}

export function buildDiagnosticsText(state, version) {
  return [
    `Pocket Calendar v${version}`,
    `模式: ${state.mode} · 状态: ${state.connectionStatus}`,
    `服务: ${formatEndpointHost(state.baseUrl)} · 命名空间: ${state.namespace}`,
    `待同步: ${state.offlineQueue?.mutations?.length || 0}`,
    `日程: ${state.masterEvents.length} · 待办: ${state.todos.length}`
  ].join('\n');
}
