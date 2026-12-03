export function beginCloudSession(ctx) {
  ctx.sessionAbort.abort();
  ctx.sessionAbort = new AbortController();
  return ctx.sessionAbort.signal;
}

export function abortCloudSession(ctx) {
  ctx.sessionAbort.abort();
}

export function isSessionSignalCurrent(ctx, signal) {
  return Boolean(
    signal && !signal.aborted && ctx.sessionAbort.signal === signal
  );
}

export function captureCloudSession(ctx) {
  return {
    signal: ctx.sessionAbort.signal,
    baseUrl: ctx.state.baseUrl,
    namespace: ctx.state.namespace
  };
}

export function isCloudSessionCurrent(ctx, session) {
  return Boolean(
    session &&
      isSessionSignalCurrent(ctx, session.signal) &&
      ctx.state.mode === 'cloud' &&
      ctx.state.baseUrl === session.baseUrl &&
      ctx.state.namespace === session.namespace
  );
}

export function isCurrentSessionFlushActive(ctx) {
  return Boolean(
    ctx.flushingOffline &&
      ctx.activeFlushSession &&
      isCloudSessionCurrent(ctx, ctx.activeFlushSession)
  );
}

export async function callSessionRpc(ctx, session, method, params) {
  try {
    const data = await ctx.client.callRpc(method, params, {
      signal: session.signal
    });
    return isCloudSessionCurrent(ctx, session) ? data : null;
  } catch (err) {
    if (err?.name === 'AbortError' && !isCloudSessionCurrent(ctx, session)) {
      return null;
    }
    throw err;
  }
}
