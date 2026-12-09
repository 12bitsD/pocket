const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export function clampViewerZoom(z) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

export function zoomAround(state, nextZoom, cx, cy) {
  const zoom = clampViewerZoom(nextZoom);
  const ratio = zoom / state.zoom;
  return {
    zoom,
    tx: cx - (cx - state.tx) * ratio,
    ty: cy - (cy - state.ty) * ratio
  };
}

export function computeFitZoom(stageW, stageH, boardW, boardH) {
  if (!stageW || !stageH || !boardW || !boardH) {
    return 1;
  }
  const fit = Math.min((stageW - 40) / boardW, (stageH - 96) / boardH, 1);
  return clampViewerZoom(fit);
}

export function stagePoint(stage, clientX, clientY) {
  const rect = stage.getBoundingClientRect();
  return {
    x: clientX - rect.left - rect.width / 2,
    y: clientY - rect.top - rect.height / 2
  };
}

export function pinchInfo(pointers) {
  const [a, b] = [...pointers.values()];
  return {
    cx: (a.x + b.x) / 2,
    cy: (a.y + b.y) / 2,
    dist: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y))
  };
}

export function ensureViewerHost(fallback) {
  const doc = globalThis.document;
  if (!doc?.body) {
    return fallback;
  }
  let host = doc.getElementById('canvas-viewer-root');
  if (!host) {
    host = doc.createElement('div');
    host.id = 'canvas-viewer-root';
    host.hidden = true;
    doc.body.appendChild(host);
  }
  return host;
}
