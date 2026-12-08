import { escapeHtml, uid } from '../domain/blocks.js';

const DARK_THEMES = new Set(['charcoal', 'sepia-dark']);
const SAFE_SIDES = Object.freeze([
  'top', 'right', 'bottom', 'left', 'keyboard'
]);

export function applySafeAreaVars(doc, insets) {
  const style = doc?.documentElement?.style;
  if (!style || !insets) {
    return;
  }
  for (const side of SAFE_SIDES) {
    const px = Math.max(0, Math.round(Number(insets[side]) || 0));
    style.setProperty(`--safe-${side}`, `${px}px`);
  }
}

export function openSharedText(store, raw) {
  const text = String(raw || '').trim();
  if (!text) {
    return false;
  }
  const firstLine = text.split('\n')[0].trim().slice(0, 36);
  const title = firstLine || '分享的片段';
  const blocks = [{ id: uid('blk'), kind: 'paragraph', text, props: {} }];
  store.createDoc(title, '随笔', blocks);
  store.flash('已接收分享内容，保存为 Paper 草稿');
  return true;
}

export function bindMobileRuntime(store, doc, win = globalThis) {
  win?.addEventListener?.('pocket-insets-changed', (ev) => {
    applySafeAreaVars(doc, ev?.detail);
  });
  win?.addEventListener?.('pocket-share-text', () => {
    openSharedText(store, win.__pocketNotesSharedText);
    win.__pocketNotesSharedText = '';
  });
  if (win?.__pocketNotesSharedText) {
    const text = win.__pocketNotesSharedText;
    win.__pocketNotesSharedText = '';
    openSharedText(store, text);
  }
  const plugin = getNotesNativePlugin();
  if (typeof plugin?.getSafeAreaInsets === 'function') {
    plugin.getSafeAreaInsets()
      .then((insets) => applySafeAreaVars(doc, insets))
      .catch(() => {});
  }
}

export function getNotesNativePlugin() {
  const cap = globalThis.Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function') {
    return null;
  }
  if (!cap.isNativePlatform()) {
    return null;
  }
  return cap.Plugins?.PocketNotes || null;
}

export function isNewerNotesRelease(installed, release) {
  if (!release || !Number.isFinite(Number(release.version_code))) {
    return false;
  }
  return Number(release.version_code) > Number(installed?.versionCode || 0);
}

export function syncNativeSystemBars(themeId) {
  const plugin = getNotesNativePlugin();
  if (plugin && typeof plugin.setSystemBars === 'function') {
    plugin.setSystemBars({ dark: DARK_THEMES.has(themeId) }).catch(() => {});
  }
}

export async function ensureInstalledNotesApp(store) {
  if (store.ui.installedApp) {
    return store.ui.installedApp;
  }
  const plugin = getNotesNativePlugin();
  if (!plugin || typeof plugin.getAppInfo !== 'function') {
    return null;
  }
  const raw = await plugin.getAppInfo();
  const info = {
    versionName: String(raw?.versionName || '0.1.0'),
    versionCode: Number(raw?.versionCode || 0),
    canInstallUpdates: Boolean(raw?.canInstallUpdates)
  };
  store.ui.installedApp = info;
  store.emitUi();
  return info;
}

export async function applyIncomingNotesRelease(store, release) {
  const plugin = getNotesNativePlugin();
  if (!plugin || !release) {
    return null;
  }
  const installed = await ensureInstalledNotesApp(store);
  if (!installed) {
    return null;
  }
  const next = isNewerNotesRelease(installed, release) ? release : null;
  const changed =
    store.ui.appUpdate?.version_code !== next?.version_code ||
    store.ui.appUpdate?.sha256 !== next?.sha256;
  store.ui.appUpdate = next;
  if (changed) {
    store.ui.appUpdateDismissed = false;
  }
  store.emitUi();
  return next;
}

export async function checkNotesAppUpdate(store) {
  if (!store.cloud.baseUrl) {
    store.flash('请先连接 Pocket Cloud 后再检查更新');
    return null;
  }
  const headers = { 'X-Pocket-Namespace': store.cloud.namespace || 'default' };
  if (store.cloud.token) {
    headers.Authorization = `Bearer ${store.cloud.token}`;
  }
  const base = store.cloud.baseUrl.replace(/\/+$/, '');
  const resp = await fetch(`${base}/v1/app/latest?app=notes`, { headers });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const json = await resp.json();
  const newer = await applyIncomingNotesRelease(store, json?.data || null);
  store.flash(
    newer ? `发现新版 v${newer.version_name}` : '当前已是最新版本'
  );
  return newer;
}

export async function installNotesAppUpdate(store) {
  const plugin = getNotesNativePlugin();
  const release = store.ui.appUpdate;
  if (!plugin || typeof plugin.installAppUpdate !== 'function') {
    store.flash('当前环境不支持应用内安装 APK');
    return null;
  }
  if (!release?.download_path || !store.cloud.baseUrl) {
    store.flash('暂无可安装的新版本');
    return null;
  }
  const base = store.cloud.baseUrl.replace(/\/+$/, '');
  store.ui.updateProgress = 0;
  store.emitUi();
  const sub = await plugin.addListener?.('updateProgress', (ev) => {
    const raw = Number(ev?.percent) || 0;
    store.ui.updateProgress = Math.max(0, Math.min(100, raw));
    store.emitUi();
  });
  try {
    const res = await plugin.installAppUpdate({
      url: `${base}${release.download_path}`,
      namespace: store.cloud.namespace || 'default',
      sha256: release.sha256 || '',
      versionName: release.version_name || ''
    });
    if (res?.status === 'PERMISSION_REQUIRED') {
      store.flash('请先允许安装未知来源应用，再重试更新');
    } else {
      store.flash('已调起系统安装器');
    }
    return res;
  } finally {
    sub?.remove?.();
    store.ui.updateProgress = null;
    store.emitUi();
  }
}

export function renderUpdateBanner(store) {
  const upd = store.ui.appUpdate;
  if (!upd || store.ui.appUpdateDismissed) {
    return '';
  }
  const ver = escapeHtml(upd.version_name || '');
  const notes = upd.notes ? ` · ${escapeHtml(upd.notes)}` : '';
  const pct = store.ui.updateProgress;
  const downloading = typeof pct === 'number';
  const bar = downloading
    ? `<div class="update-progress"><span style="width:${pct}%"></span></div>`
    : '';
  const label = downloading
    ? `下载中 ${pct}%`
    : `发现 Pocket Papers 新版 v${ver}${notes}`;
  const actions = downloading
    ? ''
    : `<div class="notes-update-actions">` +
      `<button type="button" class="primary-btn" data-install-app-update>立即更新</button>` +
      `<button type="button" class="mini-btn" data-dismiss-app-update>稍后</button></div>`;
  return `
<div class="notes-update-bar no-print" role="status">
  <div style="flex:1;min-width:0"><span>${label}</span>${bar}</div>
  ${actions}
</div>`;
}
