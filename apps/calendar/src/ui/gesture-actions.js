import { addDaysIso, isoWeekday } from '../domain/date-time.js';

const HOLD_DELAY_MS = 420;
const REPEAT_MS = 90;
const NAV_GUARD_MS = 350;
const PULL_THRESHOLD_PX = 68;
const PULL_Y_PROP = '--pull-y';

const KEY_DELTAS = Object.freeze({
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7
});

export function createPressRepeater(spec) {
  const timers = spec.timers || globalThis;
  const delay = spec.delay ?? HOLD_DELAY_MS;
  const every = spec.interval ?? REPEAT_MS;
  let delayId = null;
  let intervalId = null;
  let repeated = false;

  const tick = () => {
    if (spec.canContinue && !spec.canContinue()) {
      stop();
      return;
    }
    repeated = true;
    spec.onStep();
    if (spec.canContinue && !spec.canContinue()) {
      stop();
    }
  };
  function stop() {
    timers.clearTimeout(delayId);
    timers.clearInterval(intervalId);
    delayId = null;
    intervalId = null;
  }
  const cancel = () => {
    stop();
    repeated = false;
  };
  const start = () => {
    stop();
    delayId = timers.setTimeout(() => {
      tick();
      if (delayId !== null) {
        intervalId = timers.setInterval(tick, every);
      }
    }, delay);
  };
  const handleClick = (ev) => {
    if (!repeated) {
      return false;
    }
    repeated = false;
    ev?.preventDefault?.();
    ev?.stopPropagation?.();
    return true;
  };
  return { start, stop, cancel, handleClick };
}

export function shouldAcceptLongPressTarget(target) {
  const blocked = '.todo-check, .switch-thin, .inline-detail, input, textarea';
  return !target?.closest?.(blocked);
}

export function shouldAcceptNavTap(lastAt, now, page, currentPage) {
  if (page !== currentPage) {
    return true;
  }
  return now - lastAt >= NAV_GUARD_MS;
}

export function shouldTriggerPullRefresh(startY, currentY, scrollTop) {
  return scrollTop <= 0 && currentY - startY >= PULL_THRESHOLD_PX;
}

export function resolveQuickDateToken(token, todayIso) {
  if (token === 'next-mon') {
    const dow = isoWeekday(todayIso);
    return addDaysIso(todayIso, dow === 1 ? 7 : 8 - dow);
  }
  if (token === 'next-sat') {
    const dow = isoWeekday(todayIso);
    return addDaysIso(todayIso, dow >= 6 ? 13 - dow : 6 - dow);
  }
  return addDaysIso(todayIso, Number(token) || 0);
}

export function moveDateGridFocus(iso, key) {
  const delta = KEY_DELTAS[key];
  return delta ? addDaysIso(iso, delta) : iso;
}

export function bindPressRepeater(root, selector, handlers) {
  const rep = createPressRepeater({
    onStep: () => {
      if (handlers.activeBtn) {
        handlers.onStep(handlers.activeBtn);
      }
    },
    canContinue: () => Boolean(handlers.activeBtn?.isConnected) &&
      handlers.canContinue?.(handlers.activeBtn) !== false
  });
  const release = () => {
    handlers.activeBtn = null;
    rep.stop();
  };
  root.addEventListener('pointerdown', (ev) => {
    const btn = ev.target?.closest?.(selector);
    if (!btn || btn.disabled || ev.button > 0) {
      return;
    }
    handlers.activeBtn = btn;
    btn.addEventListener?.('pointerleave', release, { once: true });
    rep.start();
  });
  for (const type of ['pointerup', 'pointerleave']) {
    root.addEventListener(type, release, true);
  }
  for (const type of ['pointercancel', 'lostpointercapture', 'touchmove']) {
    root.addEventListener(type, () => {
      handlers.activeBtn = null;
      rep.cancel();
    }, { capture: true, passive: true });
  }
  root.addEventListener('click', (ev) => rep.handleClick(ev), true);
  return () => rep.cancel();
}

export function bindPullToRefresh(content, ui, onRefresh) {
  let startY = null;
  const reset = () => {
    startY = null;
    if (content.dataset) {
      content.dataset.pulling = 'false';
    }
    content.style?.setProperty?.(PULL_Y_PROP, '0px');
  };
  content.addEventListener('touchstart', (ev) => {
    const page = ui.store.getState().page;
    const ok = (page === 'agenda' || page === 'todo') &&
      (content.scrollTop || 0) <= 0 && !ui.quickCard;
    startY = ok ? (ev.touches?.[0]?.clientY ?? null) : null;
  }, { passive: true });
  content.addEventListener('touchmove', (ev) => {
    if (startY === null) {
      return;
    }
    const dist = Math.max(0, (ev.touches?.[0]?.clientY ?? startY) - startY);
    if (dist <= 4 && content.dataset?.pulling !== 'true') {
      return;
    }
    const pullPx = `${Math.min(dist * 0.45, 56)}px`;
    if (content.style?.getPropertyValue?.(PULL_Y_PROP) !== pullPx) {
      content.style?.setProperty?.(PULL_Y_PROP, pullPx);
    }
    const pulling = String(dist > 12);
    if (content.dataset && content.dataset.pulling !== pulling) {
      content.dataset.pulling = pulling;
    }
  }, { passive: true });
  content.addEventListener('touchend', (ev) => {
    if (startY === null) {
      return;
    }
    const endY = ev.changedTouches?.[0]?.clientY ?? startY;
    const hit = shouldTriggerPullRefresh(startY, endY, content.scrollTop || 0);
    reset();
    if (hit) {
      onRefresh();
    }
  }, { passive: true });
  content.addEventListener('touchcancel', reset, { passive: true });
}
