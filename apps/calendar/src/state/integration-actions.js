import { CloudRpcError } from '../api/cloud-client.js';
import { fetchCloudSnapshot } from './cloud-session.js';
import { reapplyOfflineOverlay } from './offline-flush.js';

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
  const res = await ctx.client.callRpc('integration.list', {});
  const integrations = res.integrations || [];
  ctx.state = { ...ctx.state, integrations };
  ctx.notify();
  return integrations;
}

export async function configureFeishuAction(ctx, spec) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, ERR_DEMO_MODE, '请先连接 Pocket Cloud');
  }
  const updated = await ctx.client.callRpc('integration.feishu.configure', {
    app_id: String(spec?.appId || '').trim(),
    app_secret: String(spec?.appSecret || '').trim()
  });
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
  const res = await ctx.client.callRpc('integration.feishu.auth_url', {});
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
  const stats = await ctx.client.callRpc('integration.feishu.sync', {});
  const snap = await fetchCloudSnapshot(ctx, ctx.state.identity);
  ctx.state = reapplyOfflineOverlay({ ...ctx.state, ...snap });
  ctx.notify();
  return stats;
}

export async function unbindFeishuAction(ctx) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, ERR_DEMO_MODE, '请先连接 Pocket Cloud');
  }
  const updated = await ctx.client.callRpc('integration.feishu.unbind', {});
  ctx.state = {
    ...ctx.state,
    integrations: replaceIntegrationItem(ctx.state.integrations, updated)
  };
  ctx.notify();
  return updated;
}
