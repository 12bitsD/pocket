export function captureSessionGuard(ctx) {
  return {
    epoch: ctx.sessionEpoch,
    baseUrl: ctx.state.baseUrl,
    namespace: ctx.state.namespace
  };
}

export function isSessionGuardCurrent(ctx, guard) {
  return Boolean(
    guard &&
      ctx.sessionEpoch === guard.epoch &&
      ctx.state.mode === 'cloud' &&
      ctx.state.baseUrl === guard.baseUrl &&
      ctx.state.namespace === guard.namespace
  );
}

export function isCurrentSessionFlushActive(ctx) {
  if (!ctx.flushingOffline) {
    return false;
  }
  return !ctx.activeFlushGuard ||
    isSessionGuardCurrent(ctx, ctx.activeFlushGuard);
}
