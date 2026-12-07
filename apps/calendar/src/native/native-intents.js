export function resolveSharedTextDraft(rawText) {
  const title = String(rawText || '').trim().slice(0, 200);
  return title ? { title, route: 'none' } : null;
}

export function resolveOpenItemTarget(payload) {
  const kind = payload?.kind === 'event' ? 'event' : 'todo';
  const id = String(payload?.id || '').trim();
  return id ? { kind, id } : null;
}

export async function consumeNativeExtras(plugin) {
  if (!plugin?.consumeLaunchExtras) {
    return null;
  }
  try {
    return await plugin.consumeLaunchExtras();
  } catch {
    return null;
  }
}

export function attachUpdateProgressListener(plugin, onPercent) {
  if (!plugin?.addListener) {
    return () => {};
  }
  const handle = plugin.addListener('updateProgress', (ev) => {
    onPercent(Number(ev?.percent ?? 0));
  });
  return () => handle?.remove?.();
}

export function tickWheelHaptic(plugin) {
  plugin?.tickHaptic?.()?.catch?.(() => null);
}
