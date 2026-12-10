import { describeConnection } from '../domain/calendar-model.js';
import { escapeHtml } from '../domain/date-time.js';
import { buildAppUpdateRowHtml } from '../native/update-bridge.js';
import { PLUS_ICON, POCKET_MARK_ICON } from './icons.js';
import {
  buildAgentsSectionHtml,
  buildPermissionsCardHtml,
  formatEndpointHost
} from './settings-device.js';
import { buildExternalCalendarsFoldHtml } from './settings-sections.js';

export { formatEndpointHost };

export function resolveEffectiveTheme(theme, prefersDark) {
  if (theme === 'auto') {
    return prefersDark ? 'black' : 'white';
  }
  return theme === 'black' ? 'black' : 'white';
}

function buildConnectionBadge(state) {
  const conn = describeConnection(state);
  const text = conn.label || '已连接';
  return `<span class="fold-badge">` +
    `<i class="dot ${conn.dotClass}" aria-hidden="true"></i>` +
    `${escapeHtml(text)}</span>`;
}

function buildConnectedCloudBody(state) {
  const qLen = (state.offlineQueue?.mutations?.length || 0) +
    (state.offlineQueue?.receipts?.length || 0);
  const queueNotice = qLen > 0
    ? `<div class="mark-tag lock">待同步 ${qLen} 项 · 恢复在线后自动重放</div>`
    : '';
  const label = state.identity?.label || '本机会话';
  const seq = escapeHtml(state.lastSeq);
  const host = escapeHtml(formatEndpointHost(state.baseUrl));
  return `<div class="stack-sm fold-body">
    <div class="jc-spec">
      ${host} · 命名空间 ${escapeHtml(state.namespace)}
      · ${escapeHtml(label)} · 同步序号 #${seq}
    </div>
    ${queueNotice}
    <div class="inline-actions">
      <button class="cmd-quiet outlined mini" type="button" data-disconnect-cloud>
        断开并切回本地
      </button>
      <button class="cmd-quiet outlined mini" type="button"
        data-copy-diagnostics>复制诊断信息</button>
    </div>
  </div>`;
}

function buildCloudLinkFormHtml(state) {
  const urlVal = escapeHtml(state.baseUrl || '');
  const nsVal = escapeHtml(state.namespace || '');
  return `<form class="stack-sm" id="cloud-link-form">
    <div class="field">
      <label for="cloud-url-input">服务器地址</label>
      <input id="cloud-url-input" name="baseUrl" type="text" inputmode="url"
        autocapitalize="off" spellcheck="false"
        placeholder="https://pocket.example.com"
        title="支持 https 域名或 IP:端口，例如 192.168.1.10:8787"
        value="${urlVal}" required>
    </div>
    <div class="field">
      <label for="cloud-ns-input">命名空间</label>
      <input id="cloud-ns-input" name="namespace"
        autocapitalize="off" spellcheck="false" autocomplete="off"
        pattern="[a-z0-9][a-z0-9_-]{0,31}" maxlength="32"
        placeholder="小写字母/数字开头，如 family" value="${nsVal}" required>
    </div>
    <p class="row-meta">命名空间即访问凭据，请勿分享给不可信的人。</p>
    <button class="btn-block primary" type="submit">连接云端</button>
  </form>`;
}

function buildThemeRowHtml(theme) {
  const cur = ['white', 'black', 'auto'].includes(theme) ? theme : 'white';
  const opts = [['auto', '跟随系统'], ['white', '暖白纸'], ['black', '夜间炭纸']];
  const btns = opts.map(([val, label]) => (
    `<button type="button" data-set-theme="${val}" ` +
    `aria-pressed="${cur === val}">${label}</button>`
  )).join('');
  return `<div class="row compact">
    <span>
      <span class="row-title">纸面主题</span>
      <span class="row-meta kbd-only-hint">桌面端按 b 快速切换</span>
    </span>
    <div class="seg-bar compact-seg">${btns}</div>
  </div>`;
}

function buildMotionRowHtml(motionOff) {
  const off = Boolean(motionOff);
  const cls = off ? 'switch-thin' : 'switch-thin off';
  return `<div class="row compact">
    <span>
      <span class="row-title">减弱动效</span>
      <span class="row-meta">关闭卡片滑入与过渡动画</span>
    </span>
    <button class="${cls}" type="button" role="switch"
      aria-label="减弱动效" aria-checked="${off}" data-toggle-motion></button>
  </div>`;
}

function buildDefaultsRowsHtml(state, uiPrefs) {
  const dur = Number(state.defaultDuration ?? uiPrefs?.defaultDuration ?? 60);
  const rem = state.defaultReminder ?? uiPrefs?.defaultReminder ?? 'notify';
  const durBtns = [[30, '30分钟'], [60, '1小时'], [120, '2小时']]
    .map(([val, label]) => (
      `<button type="button" data-set-duration="${val}" ` +
      `aria-pressed="${dur === val}">${label}</button>`
    )).join('');
  const remBtns = [['none', '不提醒'], ['notify', '提前10分'], ['alarm', '响铃']]
    .map(([val, label]) => (
      `<button type="button" data-set-default-reminder="${val}" ` +
      `aria-pressed="${rem === val}">${label}</button>`
    )).join('');
  return `<div class="row compact">
    <span class="row-title">默认日程时长</span>
    <div class="seg-bar compact-seg">${durBtns}</div>
  </div>
  <div class="row compact">
    <span class="row-title">默认提醒方式</span>
    <div class="seg-bar compact-seg">${remBtns}</div>
  </div>`;
}

function buildSpaceSummaryHtml(state) {
  const host = state.mode === 'cloud'
    ? formatEndpointHost(state.baseUrl)
    : '本机离线';
  const device = state.identity?.label || '本机设备';
  return `<div class="space-summary" aria-label="当前空间摘要">` +
    `<span class="space-host">${escapeHtml(host)}</span>` +
    `<span class="space-ns">空间 ${escapeHtml(state.namespace || 'local')}</span>` +
    `<span class="space-device">${escapeHtml(device)}</span></div>`;
}

export function buildWeekStartRowHtml(weekStart) {
  const cur = weekStart === 'sun' ? 'sun' : 'mon';
  const btns = [['mon', '周一'], ['sun', '周日']].map(([val, label]) => (
    `<button type="button" data-set-week-start="${val}" ` +
    `aria-pressed="${cur === val}">${label}</button>`
  )).join('');
  return `<div class="row compact">
    <span class="row-title">每周起始日</span>
    <div class="seg-bar compact-seg">${btns}</div>
  </div>`;
}

export function renderSettingsView(state, uiPrefs) {
  const openFolds = uiPrefs?.openFolds || null;
  const connected = state.mode === 'cloud' &&
    state.connectionStatus !== 'revoked';
  const canAdmin = Boolean(state.canAdmin);
  const heroBody = connected
    ? buildConnectedCloudBody(state)
    : `<div class="stack-sm fold-body">${buildCloudLinkFormHtml(state)}</div>`;
  const cloudOpen = openFolds?.has('cloud') ? ' open' : '';
  return `<div class="foreground-stack">
    ${buildSpaceSummaryHtml(state)}
    <article class="hero has-fold">
      <details class="fold hero-fold" data-fold-id="cloud"${cloudOpen}>
        <summary>
          <span class="t-minus">云端同步</span>
          ${buildConnectionBadge(state)}
        </summary>
        ${heroBody}
      </details>
    </article>
    ${buildPermissionsCardHtml(
      state.nativePermissions,
      openFolds,
      state.fluidPreviewEndMs
    )}
    ${buildExternalCalendarsFoldHtml(state, openFolds)}
    <section class="settings-group" aria-label="外观与偏好">
      <div class="col-head settings-group-head"><span>外观与偏好</span></div>
      <div class="rows">
        ${buildThemeRowHtml(state.theme)}
        ${buildMotionRowHtml(state.motionOff)}
        ${buildDefaultsRowsHtml(state, uiPrefs)}
        ${buildWeekStartRowHtml(uiPrefs?.weekStart)}
      </div>
    </section>
    <section class="settings-group" aria-label="应用更新">
      <div class="col-head settings-group-head"><span>应用更新</span></div>
      <div class="rows">${buildAppUpdateRowHtml(state)}</div>
    </section>
    <details class="fold" data-fold-id="data" ${openFolds?.has('data') ? 'open' : ''}>
      <summary><span>数据与桌面</span><span class="fold-badge">备份 / 小组件</span></summary>
      <div class="rows fold-body">
        <div class="row compact">
          <span>
            <span class="row-title">导出备份</span>
            <span class="row-meta">标准 ICS 日历或完整 JSON 数据</span>
          </span>
          <div class="inline-actions">
            <button class="cmd-quiet outlined mini" type="button"
              data-export-data="ics">导出 ICS</button>
            <button class="cmd-quiet outlined mini" type="button"
              data-export-data="json">导出 JSON</button>
          </div>
        </div>
        <div class="row compact">
          <span>
            <span class="row-title">清理历史记录</span>
            <span class="row-meta">移除 90 天前的单次日程与已完成待办</span>
          </span>
          <button class="cmd-quiet outlined mini" type="button"
            data-purge-old>立即清理</button>
        </div>
        ${state.mode !== 'cloud' ? `<div class="row compact">
          <span>
            <span class="row-title">清空演示数据</span>
            <span class="row-meta">移除内置示例日程与待办，从空白开始</span>
          </span>
          <button class="cmd-quiet outlined mini" type="button"
            data-reset-demo>清空示例</button>
        </div>` : ''}
        <div class="row compact">
          <span>
            <span class="row-title">桌面卡片与快捷指令</span>
            <span class="row-meta">工单式卡片展示下个提醒与日期标签，支持快捷新建闹钟/日程/待办</span>
          </span>
          ${state.nativePermissions ? `<div class="inline-actions">
            <button class="cmd-quiet outlined mini" type="button"
              data-pin-widget>添加卡片</button>
          </div>` : ''}
        </div>
      </div>
    </details>
    <div class="col-head">
      <span>已绑定 Agent (${state.agents.length})</span>
      <button class="cmd-quiet outlined mini with-icon" type="button"
        data-open-agent>${PLUS_ICON} 绑定 Agent</button>
    </div>
    ${buildAgentsSectionHtml(state, canAdmin)}
    <p class="man-line kbd-hint">
      快捷键：[d] 今日 · [m] 月历 · [t] 待办 · [c] 设置 · [n] 新建 · [b] 主题
    </p>
    <footer class="settings-footer">
      <span class="settings-brand">${POCKET_MARK_ICON}<span>Pocket Calendar v0.3.4 · 数据仅保存在本机与你的自有服务器</span></span><br>
      界面字体 IBM Plex（SIL Open Font License 1.1）
    </footer>
  </div>`;
}
