import { captureSessionGuard, isSessionGuardCurrent } from './session-guard.js';
import { hasScope } from './sync-reducer.js';

export async function refreshAdminLists(ctx) {
  if (ctx.state.mode !== 'cloud' || !hasScope(ctx.state.identity, '*')) {
    return;
  }
  const guard = captureSessionGuard(ctx);
  const agRes = await ctx.client.callRpc('agent.list', {});
  if (!isSessionGuardCurrent(ctx, guard)) {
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
  const guard = captureSessionGuard(ctx);
  const res = await ctx.client.callRpc('agent.set', spec);
  if (!isSessionGuardCurrent(ctx, guard)) {
    return res;
  }
  await refreshAdminLists(ctx);
  return res;
}

export async function revokeAgentAction(ctx, agentId) {
  if (ctx.state.mode === 'cloud') {
    const guard = captureSessionGuard(ctx);
    await ctx.client.callRpc('agent.revoke', { agent_id: agentId });
    if (!isSessionGuardCurrent(ctx, guard)) {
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

function resolveGrantFlags(agent, patch) {
  return {
    canRead: patch.canRead ?? Boolean(agent?.canRead ?? agent?.can_read),
    canWrite: patch.canWrite ?? Boolean(agent?.canWrite ?? agent?.can_write)
  };
}

async function runSingleScopeGrant(ctx, agentId, patch) {
  const current = ctx.state.agents.find((a) => a.agent_id === agentId);
  if (!current) {
    return null;
  }
  const { canRead, canWrite } = resolveGrantFlags(current, patch);
  const applyLocal = () => {
    ctx.state = {
      ...ctx.state,
      agents: ctx.state.agents.map((a) => (
        a.agent_id === agentId ? { ...a, canRead, canWrite } : a
      ))
    };
    ctx.notify();
  };
  if (ctx.state.mode === 'cloud') {
    const guard = captureSessionGuard(ctx);
    try {
      await ctx.client.callRpc('agent.set', {
        agent_id: agentId,
        name: current.name,
        endpoint_url: current.endpoint_url || '',
        can_read: canRead,
        can_write: canWrite
      });
    } catch (err) {
      ctx.lastGrantError = err;
      throw err;
    }
    if (!isSessionGuardCurrent(ctx, guard)) {
      return null;
    }
    await refreshAdminLists(ctx).catch((err) => {
      ctx.lastGrantError = err;
    });
    if (!isSessionGuardCurrent(ctx, guard)) {
      return null;
    }
  }
  applyLocal();
  return { agent_id: agentId, canRead, canWrite };
}

export function setAgentScopeGrantAction(ctx, agentId, patch) {
  const next = ctx.grantChain.then(
    () => runSingleScopeGrant(ctx, agentId, patch)
  );
  ctx.grantChain = next.catch(() => null);
  return next;
}
