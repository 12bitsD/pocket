import { isCloudSessionCurrent } from './session-guard.js';
import { hasScope } from './sync-reducer.js';

export async function refreshAdminLists(ctx) {
  if (ctx.state.mode !== 'cloud' || !hasScope(ctx.state.identity, '*')) {
    return;
  }
  const signal = ctx.sessionAbort.signal;
  const agRes = await ctx.client.callRpc('agent.list', {});
  if (!isCloudSessionCurrent(ctx, signal)) {
    return;
  }
  ctx.state = {
    ...ctx.state,
    agents: agRes.agents || []
  };
  ctx.notify();
}

function normalizeAgentDraft(draft) {
  const rawId = String(draft.agentId || draft.agent_id || '')
    .trim()
    .toLowerCase();
  const agentId = rawId.startsWith('@') ? rawId : `@${rawId}`;
  const url = String(draft.endpointUrl || draft.endpoint_url || '').trim();
  const cred = String(draft.credential || '').trim();
  return {
    agent_id: agentId,
    name: String(draft.name || agentId).trim(),
    endpoint_url: url,
    credential: cred || null
  };
}

export async function saveAgentAction(ctx, draft) {
  const spec = normalizeAgentDraft(draft);
  if (ctx.state.mode !== 'cloud') {
    const next = [
      ...ctx.state.agents.filter((a) => a.agent_id !== spec.agent_id),
      {
        agent_id: spec.agent_id,
        name: spec.name,
        endpoint_url: spec.endpoint_url,
        active: true,
        updated_at: ''
      }
    ];
    ctx.state = { ...ctx.state, agents: next };
    ctx.notify();
    return { agent_id: spec.agent_id, active: true };
  }
  const signal = ctx.sessionAbort.signal;
  const res = await ctx.client.callRpc('agent.set', spec);
  if (!isCloudSessionCurrent(ctx, signal)) {
    return res;
  }
  await refreshAdminLists(ctx);
  return res;
}

export async function revokeAgentAction(ctx, agentId) {
  if (ctx.state.mode === 'cloud') {
    const signal = ctx.sessionAbort.signal;
    await ctx.client.callRpc('agent.revoke', { agent_id: agentId });
    if (!isCloudSessionCurrent(ctx, signal)) {
      return;
    }
    await refreshAdminLists(ctx);
    return;
  }
  ctx.state = {
    ...ctx.state,
    agents: ctx.state.agents.map((a) => (
      a.agent_id === agentId ? { ...a, active: false } : a
    ))
  };
  ctx.notify();
}
