const MAIN_TABS = Object.freeze(['agenda', 'month', 'todo']);
const FLIP_MS = 180;
const EXIT_MS = 160;
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';

export function shouldRunMotion(doc, state) {
  if (!doc || doc.hidden || doc.visibilityState === 'hidden') {
    return false;
  }
  if (state?.motionOff || state?.connectionStatus === 'SAVING' ||
      state?.connectionStatus === 'suspended') {
    return false;
  }
  const mq = doc.defaultView?.matchMedia?.(
    '(prefers-reduced-motion: reduce)'
  );
  return !mq?.matches;
}

export function captureFlipRects(container) {
  const rects = new Map();
  for (const el of container?.querySelectorAll?.('[data-item-key]') || []) {
    const key = el.getAttribute('data-item-key');
    const box = el.getBoundingClientRect?.();
    if (key && box && !rects.has(key)) {
      rects.set(key, { top: box.top, left: box.left });
    }
  }
  return rects;
}

function safeAnimate(el, keyframes, options) {
  try {
    return typeof el?.animate === 'function'
      ? el.animate(keyframes, options)
      : null;
  } catch {
    return null;
  }
}

function playRowFlip(el, prev) {
  const box = el.getBoundingClientRect();
  const dx = prev.left - box.left;
  const dy = prev.top - box.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
    return false;
  }
  return Boolean(safeAnimate(el, [
    { transform: `translate(${dx}px, ${dy}px)` },
    { transform: 'translate(0px, 0px)' }
  ], { duration: FLIP_MS, easing: EASE_OUT }));
}

function playRowEnter(el) {
  return Boolean(safeAnimate(
    el,
    [{ opacity: 0 }, { opacity: 1 }],
    { duration: 140, easing: 'ease-out' }
  ));
}

export function playFlipRects(container, prevRects, doc, state) {
  if (!prevRects?.size || !shouldRunMotion(doc, state)) {
    return 0;
  }
  let played = 0;
  const seen = new Set();
  for (const el of container?.querySelectorAll?.('[data-item-key]') || []) {
    const key = el.getAttribute('data-item-key');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const prev = prevRects.get(key);
    const moved = prev ? playRowFlip(el, prev) : playRowEnter(el);
    if (moved) {
      played += 1;
    }
  }
  return played;
}

export function animateRowExit(el, doc, state) {
  if (!shouldRunMotion(doc, state)) {
    return Promise.resolve();
  }
  const anim = safeAnimate(el, [
    { opacity: 1, transform: 'translateX(0)' },
    { opacity: 0, transform: 'translateX(-12px)' }
  ], { duration: EXIT_MS, easing: 'ease-out' });
  return anim?.finished?.catch(() => null) || Promise.resolve();
}

export function resolvePageEnterAnim(fromPage, toPage) {
  const fromIdx = MAIN_TABS.indexOf(fromPage);
  const toIdx = MAIN_TABS.indexOf(toPage);
  if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
    return toIdx > fromIdx ? 'view-enter-next' : 'view-enter-prev';
  }
  if (fromIdx >= 0 && toIdx < 0) {
    return 'view-enter-up';
  }
  if (fromIdx < 0 && toIdx >= 0) {
    return 'view-enter-down';
  }
  return '';
}

export function syncDocumentMotionFlag(doc) {
  const root = doc?.documentElement;
  if (!root) {
    return;
  }
  const hidden = Boolean(doc.hidden || doc.visibilityState === 'hidden');
  root.setAttribute('data-hidden', String(hidden));
}
