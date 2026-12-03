import { CloudRpcError } from '../api/cloud-client.js';
import { fetchCloudSnapshot } from './cloud-session.js';
import { reapplyOfflineOverlay } from './offline-flush.js';
import { callSessionRpc, captureCloudSession } from './session-guard.js';

const ERR_DEMO_MODE = 'DEMO_MODE';

function replaceIntegrationItem(list, updated) {
  const items = Array.isArray(list) ? list : [];
  const next = items.filter((item) => item.provider !== updated.provider);
  return [...next, updated];
}

export async function refreshIntegrationsAction(ctx) {
  if (ctx.state.mode !== 'cloud') {
    return [];
  }
  const session = captureCloudSession(ctx);
  const res = await callSessionRpc(ctx, session, 'integration.list', {});
  if (!res) {
    return [];
  }
  const integrations = res.integrations || [];
  ctx.state = { ...ctx.state, integrations };
  ctx.notify();
  return integrations;
}

export async function configureFeishuAction(ctx, spec) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, ERR_DEMO_MODE, '请先连接 Pocket Cloud');
  }
  const session = captureCloudSession(ctx);
  const updated = await callSessionRpc(
    ctx,
    session,
    'integration.feishu.configure',
    {
      app_id: String(spec?.appId || '').trim(),
      app_secret: String(spec?.appSecret || '').trim()
    }
  );
  if (!updated) {
    return updated;
  }
  ctx.state = {
    ...ctx.state,
    integrations: replaceIntegrationItem(ctx.state.integrations, updated)
  };
  ctx.notify();
  return updated;
}

export async function startFeishuOAuthAction(ctx) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, ERR_DEMO_MODE, '请先连接 Pocket Cloud');
  }
  const session = captureCloudSession(ctx);
  const res = await callSessionRpc(
    ctx, session, 'integration.feishu.auth_url', {}
  );
  if (!res) {
    return res;
  }
  const url = String(res?.auth_url || '');
  const plugin = globalThis?.Capacitor?.Plugins?.PocketAlarm;
  if (url && plugin?.openExternalUrl) {
    await plugin.openExternalUrl({ url });
  } else if (url && typeof window !== 'undefined' && window.open) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return res;
}

export async function syncFeishuNowAction(ctx) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, ERR_DEMO_MODE, '请先连接 Pocket Cloud');
  }
  const session = captureCloudSession(ctx);
  const stats = await callSessionRpc(
    ctx, session, 'integration.feishu.sync', {}
  );
  if (!stats) {
    return stats;
  }
  const snap = await fetchCloudSnapshot(ctx, session);
  if (!snap) {
    return stats;
  }
  ctx.state = reapplyOfflineOverlay({ ...ctx.state, ...snap });
  ctx.notify();
  return stats;
}

export async function unbindFeishuAction(ctx) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, ERR_DEMO_MODE, '请先连接 Pocket Cloud');
  }
  const session = captureCloudSession(ctx);
  const updated = await callSessionRpc(
    ctx, session, 'integration.feishu.unbind', {}
  );
  if (!updated) {
    return updated;
  }
  ctx.state = {
    ...ctx.state,
    integrations: replaceIntegrationItem(ctx.state.integrations, updated)
  };
  ctx.notify();
  return updated;
}
