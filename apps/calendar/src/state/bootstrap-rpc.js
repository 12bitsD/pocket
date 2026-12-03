import { extractMasterEvents } from '../domain/calendar-model.js';
import {
  computeDefaultSyncRange,
  localDateIso
} from '../domain/date-time.js';

function inferSource(identity, explicitSource, isNative) {
  if (explicitSource) {
    return explicitSource;
  }
  if (isNative || identity?.kind === 'device') {
    return 'local';
  }
  if (identity?.kind === 'agent') {
    return 'agent';
  }
  return 'web';
}

async function requireBootstrapSnapshot(ctx, range, callOpts) {
  const boot = await ctx.client.callRpc('sync.bootstrap', {
    start_date: range.startDate,
    end_date: range.endDate
  }, callOpts);
  if (!Array.isArray(boot?.events) || !Array.isArray(boot?.todos)) {
    throw new Error('sync.bootstrap returned an invalid snapshot');
  }
  return {
    identity: boot.identity || null,
    latestSeq: Number(boot.latest_seq || 0),
    hasLatestSeq: typeof boot.latest_seq === 'number',
    snapshot: {
      masterEvents: extractMasterEvents(boot.events),
      todos: boot.todos,
      agents: boot.agents || [],
      integrations: boot.integrations || []
    }
  };
}

export async function fetchCloudSnapshot(ctx) {
  const range = computeDefaultSyncRange(localDateIso(0, ctx.clock()));
  const fast = await requireBootstrapSnapshot(ctx, range);
  return fast.snapshot;
}

export async function loadColdBootstrap(ctx, baseUrl, namespace, opts) {
  const reqSrc = opts?.source || (ctx.isNative ? 'local' : 'web');
  const range = computeDefaultSyncRange(localDateIso(0, ctx.clock()));
  const callOpts = { baseUrl, namespace, source: reqSrc, signal: opts?.signal };
  const fast = await requireBootstrapSnapshot(ctx, range, callOpts);
  return {
    identity: {
      ...fast.identity,
      source: inferSource(fast.identity, opts?.source, ctx.isNative)
    },
    snapshot: fast.snapshot,
    latestSeq: fast.latestSeq,
    hasLatestSeq: fast.hasLatestSeq
  };
}
