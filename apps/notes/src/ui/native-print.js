export async function printCurrentDocument(opts = {}) {
  const title = opts.title || 'Pocket Papers';
  const landscape = Boolean(opts.landscape);
  const cap = globalThis.Capacitor;
  const plugin = cap?.isNativePlatform?.() ? cap.Plugins?.PocketNotes : null;
  if (plugin?.printDocument) {
    try {
      await plugin.printDocument({ title, landscape });
      return 'native';
    } catch (err) {
      console.warn(
        '[papers] native print unavailable, using browser print',
        err
      );
    }
  }
  globalThis.window?.print?.();
  return 'browser';
}
