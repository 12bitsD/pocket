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

export function isCloudSessionCurrent(ctx, signal) {
  return isSessionSignalCurrent(ctx, signal) && ctx.state.mode === 'cloud';
}

export function isCurrentSessionFlushActive(ctx) {
  return Boolean(
    ctx.flushingOffline &&
      ctx.activeFlushSignal &&
      isCloudSessionCurrent(ctx, ctx.activeFlushSignal)
  );
}
