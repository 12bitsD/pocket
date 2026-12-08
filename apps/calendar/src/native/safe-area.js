const SIDES = Object.freeze(['top', 'right', 'bottom', 'left']);

function toInsetPx(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return '0px';
  }
  return `${Math.round(num)}px`;
}

export function applySafeAreaVars(doc, insets) {
  const style = doc?.documentElement?.style;
  if (!style || !insets) {
    return;
  }
  for (const side of SIDES) {
    style.setProperty(`--native-inset-${side}`, toInsetPx(insets[side]));
  }
}

export function bindNativeSafeArea(doc, plugin, win) {
  if (!doc?.documentElement?.style) {
    return Promise.resolve();
  }
  win?.addEventListener?.('pocket-insets-changed', (ev) => {
    applySafeAreaVars(doc, ev?.detail);
  });
  if (typeof plugin?.getSafeAreaInsets !== 'function') {
    return Promise.resolve();
  }
  return Promise.resolve()
    .then(() => plugin.getSafeAreaInsets())
    .then(
      (insets) => applySafeAreaVars(doc, insets),
      () => {}
    );
}
