import { normalizeBaseUrl } from '../api/cloud-client.js';
import { CHEVRON_RIGHT_ICON, CLOSE_ICON } from '../ui/icons.js';
import { escapeHtml } from '../domain/date-time.js';
import {
  captureCloudSession,
  isCloudSessionCurrent
} from '../state/session-guard.js';

export function buildAppUpdateBannerHtml(state) {
  const upd = state.appUpdate;
  if (!state.isNativeAndroid || !upd || state.appUpdateDismissed) {
    return '';
  }
  const ver = escapeHtml(upd.version_name || '');
  const note = upd.notes
    ? `<details class="update-notes"><summary class="with-icon">` +
      `${CHEVRON_RIGHT_ICON}<span>更新说明</span></summary>` +
      `<p>${escapeHtml(upd.notes)}</p></details>`
    : '';
  return `<div class="perm-alert-bar compact" role="status">
    <div class="update-bar-main">
      <span class="update-bar-title">发现新版 v${ver}</span>
      <div class="inline-actions">
        <button class="cmd-primary mini" type="button"
          data-install-app-update>立即更新</button>
        <button class="cmd-quiet mini" type="button"
          aria-label="在浏览器中打开下载页" data-open-release>浏览器下载</button>
        <button class="icon-btn" type="button" aria-label="忽略本次更新提示"
          data-dismiss-app-update>${CLOSE_ICON}</button>
      </div>
    </div>
    ${note}
  </div>`;
}

export function buildAppUpdateRowHtml(state) {
  if (!state.isNativeAndroid) {
    return '';
  }
  const cur = escapeHtml(state.installedApp?.versionName || '0.3.4');
  const upd = state.appUpdate;
  const sub = upd
    ? `有新版 v${escapeHtml(upd.version_name)}`
    : `当前 v${cur}`;
  const installBtn = upd
    ? '<button class="cmd-primary mini" type="button" ' +
      'data-install-app-update>立即更新</button>' +
      '<button class="cmd-quiet mini" type="button" ' +
      'aria-label="在浏览器中打开下载页" data-open-release>浏览器下载</button>'
    : '';
  const checkBtn = state.mode === 'cloud'
    ? '<button class="cmd-quiet outlined mini" type="button" ' +
      'data-check-app-update>检查更新</button>'
    : '';
  return `<div class="row compact">
      <span>
        <span class="row-title">应用更新</span>
        <span class="row-meta" id="update-status-meta">${sub}</span>
        <progress class="update-progress" id="update-progress"
          max="100" value="0" aria-label="下载进度" hidden></progress>
      </span>
      <div class="inline-actions">${checkBtn}${installBtn}</div>
    </div>`;
}

function isNewerRelease(installed, release) {
  if (!release || !Number.isFinite(Number(release.version_code))) {
    return false;
  }
  const curCode = Number(installed?.versionCode || 0);
  return Number(release.version_code) > curCode;
}

export async function ensureInstalledAppInfo(ctx) {
  if (ctx.state.installedApp) {
    return ctx.state.installedApp;
  }
  const plugin = ctx.updatePlugin;
  if (!plugin || typeof plugin.getAppInfo !== 'function') {
    return null;
  }
  try {
    const raw = await plugin.getAppInfo();
    const info = {
      versionName: String(raw?.versionName || '0.0.0'),
      versionCode: Number(raw?.versionCode || 0),
      canInstallUpdates: Boolean(raw?.canInstallUpdates)
    };
    ctx.state = { ...ctx.state, installedApp: info };
    ctx.notify(new Set(['installedApp']));
    return info;
  } catch (err) {
    ctx.lastBridgeError = err;
    throw err;
  }
}

export async function applyIncomingRelease(ctx, release) {
  if (!ctx.isNative || !release) {
    return null;
  }
  const session = captureCloudSession(ctx);
  const installed = await ensureInstalledAppInfo(ctx);
  if (!installed || !isCloudSessionCurrent(ctx, session)) {
    return null;
  }
  const nextUpdate = isNewerRelease(installed, release) ? release : null;
  const changed = ctx.state.appUpdate?.version_code !==
    nextUpdate?.version_code ||
    ctx.state.appUpdate?.sha256 !== nextUpdate?.sha256;
  ctx.state = {
    ...ctx.state,
    appUpdate: nextUpdate,
    appUpdateDismissed: changed ? false : ctx.state.appUpdateDismissed
  };
  ctx.notify();
  return nextUpdate;
}

export async function checkAppUpdateAction(ctx) {
  if (ctx.state.mode !== 'cloud') {
    throw new Error('请先连接 Pocket Cloud 后再检查更新');
  }
  const session = captureCloudSession(ctx);
  const installed = await ensureInstalledAppInfo(ctx);
  if (!isCloudSessionCurrent(ctx, session)) {
    return { available: false, release: null, installed };
  }
  let release = null;
  try {
    release = await ctx.client.fetchLatestApp();
  } catch (err) {
    if (err?.name !== 'AbortError' || isCloudSessionCurrent(ctx, session)) {
      throw err;
    }
  }
  if (!isCloudSessionCurrent(ctx, session)) {
    return { available: false, release: null, installed };
  }
  const newer = installed && isNewerRelease(installed, release)
    ? release
    : null;
  ctx.state = {
    ...ctx.state,
    appUpdate: newer,
    appUpdateDismissed: false
  };
  ctx.notify();
  return {
    available: Boolean(newer),
    release: newer,
    installed
  };
}

export async function installAppUpdateAction(ctx) {
  const plugin = ctx.updatePlugin;
  if (!plugin || typeof plugin.installAppUpdate !== 'function') {
    throw new Error('当前环境不支持应用内安装 APK');
  }
  const release = ctx.state.appUpdate;
  if (!release?.download_path) {
    throw new Error('暂无可安装的新版本');
  }
  const baseUrl = normalizeBaseUrl(ctx.state.baseUrl);
  const url = `${baseUrl}${release.download_path}`;
  return plugin.installAppUpdate({
    url,
    namespace: ctx.state.namespace || '',
    sha256: release.sha256 || '',
    versionName: release.version_name || ''
  });
}

export function dismissAppUpdateAction(ctx) {
  if (!ctx.state.appUpdateDismissed) {
    ctx.state = { ...ctx.state, appUpdateDismissed: true };
    ctx.notify();
  }
}
