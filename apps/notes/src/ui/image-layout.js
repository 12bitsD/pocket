function positiveDim(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function computeImageBox(props = {}, containerWidth = 680) {
  const rawW = positiveDim(props.width);
  const rawH = positiveDim(props.height);
  const dpr = Math.max(1, positiveDim(props.dpr) || 1);
  const hasSize = rawW > 0 && rawH > 0;
  const logicalWidth = rawW > 0
    ? Math.min(containerWidth, Math.round(rawW / dpr))
    : containerWidth;
  return {
    logicalWidth,
    aspect: hasSize ? `${rawW} / ${rawH}` : '',
    isTall: hasSize && rawW / rawH < 0.55
  };
}

function drawBitmapToCanvas(bmp, width, height) {
  const canvas = globalThis.document?.createElement('canvas');
  if (!canvas) {
    return null;
  }
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, width, height);
  return canvas;
}

export async function readNormalizedImage(blob, maxEdge = 2048, force = false) {
  if (typeof globalThis.createImageBitmap !== 'function') {
    return null;
  }
  let bmp = null;
  try {
    bmp = await globalThis.createImageBitmap(blob, {
      imageOrientation: 'from-image'
    });
  } catch {
    bmp = await globalThis.createImageBitmap(blob);
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const width = Math.max(1, Math.round(bmp.width * scale));
    const height = Math.max(1, Math.round(bmp.height * scale));
    const canvas = scale >= 1 && !force
      ? null
      : drawBitmapToCanvas(bmp, width, height);
    return { width, height, canvas };
  } finally {
    bmp.close?.();
  }
}

function shrinkCanvas(canvas) {
  const small = globalThis.document?.createElement('canvas');
  if (!small) {
    return canvas;
  }
  small.width = Math.max(1, Math.round(canvas.width * 0.6));
  small.height = Math.max(1, Math.round(canvas.height * 0.6));
  small.getContext('2d')?.drawImage(canvas, 0, 0, small.width, small.height);
  return small;
}

export function encodeCompactImage(canvas, maxChars = 260000) {
  if (!canvas) {
    return '';
  }
  for (const quality of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL('image/webp', quality);
    if (url.length <= maxChars) {
      return url;
    }
  }
  return shrinkCanvas(canvas).toDataURL('image/webp', 0.65);
}
