import {
  callSessionRpc,
  captureCloudSession,
  isCloudSessionCurrent
} from './session-guard.js';
import { hasScope } from './sync-reducer.js';

export async function refreshAdminLists(ctx) {
  if (ctx.state.mode !== 'cloud' || !hasScope(ctx.state.identity, '*')) {
    return;
  }
  const session = captureCloudSession(ctx);
  ctx.state = { ...ctx.state, adminLoading: true };
  ctx.notify();
  try {
    const agRes = await callSessionRpc(ctx, session, 'agent.list', {});
    ctx.state = {
      ...ctx.state,
      agents: agRes ? (agRes.agents || []) : ctx.state.agents
    };
  } finally {
    if (isCloudSessionCurrent(ctx, session)) {
      ctx.state = { ...ctx.state, adminLoading: false };
      ctx.notify();
    }
  }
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
  const session = captureCloudSession(ctx);
  const res = await callSessionRpc(ctx, session, 'agent.set', spec);
  if (!res) {
    return res;
  }
  await refreshAdminLists(ctx);
  return res;
}

export async function revokeAgentAction(ctx, agentId) {
  if (ctx.state.mode === 'cloud') {
    const session = captureCloudSession(ctx);
    const res = await callSessionRpc(ctx, session, 'agent.revoke', {
      agent_id: agentId
    });
    if (!res) {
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
