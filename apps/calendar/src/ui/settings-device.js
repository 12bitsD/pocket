import { escapeHtml } from '../domain/date-time.js';
import { previewRemainingSeconds } from '../native/surface-bridge.js';
import { ARROW_RIGHT_ICON } from './icons.js';

const BASE_PERMISSION_ITEMS = Object.freeze([
  Object.freeze(['exactAlarm', '精确闹钟', '整点准时触发，不被系统省电延迟']),
  Object.freeze(['notifications', '通知与铃声', '在通知栏与锁屏显示提醒横幅']),
  Object.freeze(['fullScreenIntent', '锁屏全屏唤醒', '响铃时直接点亮屏幕显示操作']),
  Object.freeze([
    'batteryOptimization',
    '忽略电池优化',
    '加入系统后台白名单，防止断网休眠'
  ])
]);

const LIVE_UPDATE_ITEM = Object.freeze([
  'liveUpdates',
  '流体云实时通知',
  '响铃与贪睡期间在状态栏胶囊和锁屏实时展示'
]);

export function resolvePermissionItems(perms) {
  if (perms?.liveUpdatesSupported) {
    return [...BASE_PERMISSION_ITEMS, LIVE_UPDATE_ITEM];
  }
  return BASE_PERMISSION_ITEMS;
}

export function buildPermissionAlertHtml(perms) {
  if (!perms) {
    return '';
  }
  const missing = BASE_PERMISSION_ITEMS
    .slice(0, 3)
    .filter(([key]) => !perms[key])
    .map(([, label]) => label);
  if (missing.length === 0) {
    return '';
  }
  return `<div class="perm-alert-bar" role="status">
    <span>缺少权限：${missing.join('、')}，可能无法准点响铃</span>
    <button class="cmd-quiet outlined mini with-icon" type="button"
      data-open-settings>去开启 ${ARROW_RIGHT_ICON}</button>
  </div>`;
}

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

function resolvePermissionRowStatus(ready, blockedByBase) {
  if (ready) {
    return { text: '已就绪', dotCls: 'ok', actionable: false };
  }
  if (blockedByBase) {
    return { text: '需先开启通知', dotCls: 'off', actionable: false };
  }
  return { text: '待开启', dotCls: 'mark', actionable: true };
}

function buildPermissionRowHtml(perms, item) {
  const [key, label, hint] = item;
  const ready = Boolean(perms[key]);
  const blocked = key === 'liveUpdates' && !perms.notifications;
  const status = resolvePermissionRowStatus(ready, blocked);
  const aria = escapeHtml(`去开启：${label}`);
  const btn = status.actionable
    ? `<button class="cmd-quiet outlined mini" type="button"
        aria-label="${aria}" data-perm-jump="${key}">去开启</button>`
    : '';
  return `<div class="row compact">
    <span>
      <span class="row-title">${label}</span>
      <span class="row-meta">${hint}</span>
    </span>
    <div class="inline-actions">
      <span class="receipt-code">` +
        `<i class="dot ${status.dotCls}" aria-hidden="true"></i>` +
        `${status.text}</span>
      ${btn}
    </div>
  </div>`;
}

function buildPreviewActionsHtml(previewEndMs, nowMs) {
  const leftSecs = previewRemainingSeconds(previewEndMs, nowMs);
  const fluidLabel = leftSecs > 0
    ? `结束预览 · ${leftSecs}s`
    : '预览流体云';
  const fluidAria = leftSecs > 0 ? '结束流体云预览' : '预览流体云 60 秒';
  const previewHint = leftSecs > 0
    ? '<p class="jc-spec fold-note">预览进行中：按 Home 键回桌面查看状态栏胶囊与实时进度卡。</p>'
    : '';
  return `${previewHint}<div class="inline-actions">
    <button class="cmd-quiet outlined mini" type="button"
      data-perm-test-ring>测试响铃</button>
    <button class="cmd-quiet outlined mini" type="button"
      aria-label="10 秒后触发锁屏响铃测试"
      data-perm-test-lockscreen>锁屏测试 · 10s</button>
    <button class="cmd-quiet outlined mini" type="button"
      aria-label="${fluidAria}" data-perm-test-fluid>${fluidLabel}</button>
    <button class="cmd-quiet mini" type="button"
      aria-label="重新自检设备响铃权限" data-perm-refresh>重新自检</button>
  </div>`;
}

export function buildPermissionsCardHtml(
  perms,
  openFolds,
  previewEndMs = 0,
  nowMs = Date.now()
) {
  if (!perms) {
    return '';
  }
  const items = resolvePermissionItems(perms);
  const readyCount = items.filter(([k]) => Boolean(perms[k])).length;
  const allReady = readyCount === items.length;
  const badgeText = allReady
    ? '全部就绪'
    : `${readyCount}/${items.length} 已就绪`;
  const rowsHtml = items
    .map((item) => buildPermissionRowHtml(perms, item))
    .join('');
  const openAttr = openFolds?.has('perms') ? 'open' : '';
  return `<details class="fold" data-fold-id="perms" ${openAttr}>
    <summary>
      <span>设备闹钟权限 (${items.length})</span>
      <span class="fold-badge">` +
        `<i class="dot ${allReady ? 'ok' : 'mark'}"></i>${badgeText}</span>
    </summary>
    <div class="stack-sm fold-body">
      <div class="rows" role="group" aria-label="设备闹钟权限自检">
        ${rowsHtml}
      </div>
      <p class="jc-spec fold-note">
        ColorOS / OPPO：建议允许「自启动」与「后台弹出界面」防止锁屏冻结，并确认响铃通知渠道已开启。
      </p>
      ${buildPreviewActionsHtml(previewEndMs, nowMs)}
    </div>
  </details>`;
}

function buildAgentStateBtnHtml(inactive, canAdmin, id) {
  if (!canAdmin) {
    return '';
  }
  if (inactive) {
    return `<button class="cmd-quiet outlined mini" type="button" ` +
      `data-enable-agent="${id}">重新启用</button>`;
  }
  return `<button class="cmd-quiet mini danger" type="button" ` +
    `data-revoke-agent="${id}">停用</button>`;
}

function buildAgentRowHtml(ag, canAdmin) {
  const inactive = ag.active === false;
  const statusText = inactive ? '已停用' : '已启用';
  const id = escapeHtml(ag.agent_id);
  const host = formatEndpointHost(ag.endpoint_url);
  const urlText = escapeHtml(host || '未配置地址');
  const stateBtn = buildAgentStateBtnHtml(inactive, canAdmin, id);
  return `<div class="row compact${inactive ? ' past' : ''}">
    <span>
      <span class="row-title"><b>${id}</b> · ${escapeHtml(ag.name)}</span>
      <span class="row-meta">${urlText} · ${statusText}</span>
    </span>
    <div class="inline-actions">
      <button class="cmd-quiet outlined mini" type="button"
        data-edit-agent="${id}">编辑</button>
      ${stateBtn}
    </div>
  </div>`;
}

export function buildAgentsSectionHtml(state, canAdmin) {
  if (state.adminLoading) {
    return '<div class="rows agent-skeleton" aria-busy="true" ' +
      'aria-label="正在加载 Agent 列表">' +
      '<div class="skeleton-row"></div><div class="skeleton-row"></div></div>';
  }
  if (state.agents.length === 0) {
    return '<div class="empty unboxed">尚未绑定外部 Agent，' +
      '绑定后即可将待办投递给 Agent 执行</div>';
  }
  const rows = state.agents
    .map((ag) => buildAgentRowHtml(ag, canAdmin))
    .join('');
  return `<div class="rows">${rows}</div>`;
}

export function maskNamespace(raw) {
  const ns = String(raw || '').trim();
  if (!ns) {
    return '(未设置)';
  }
  return `${ns.slice(0, 2)}***`;
}

export function buildDiagnosticsText(state, version) {
  const ns = maskNamespace(state.namespace);
  return [
    `Pocket Calendar v${version}`,
    `模式: ${state.mode} · 状态: ${state.connectionStatus}`,
    `服务: ${formatEndpointHost(state.baseUrl)} · 命名空间: ${ns}`,
    `待同步: ${state.offlineQueue?.mutations?.length || 0}`,
    `日程: ${state.masterEvents.length} · 待办: ${state.todos.length}`
  ].join('\n');
}
