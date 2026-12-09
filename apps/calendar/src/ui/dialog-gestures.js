import { closeFormDialog } from './dialogs.js';
import { SWIPE_MIN_PX, SWIPE_RATIO } from './gesture-constants.js';

function requestGuardedClose(dialog, fallbackDoc) {
  const doc = dialog.ownerDocument || fallbackDoc;
  const win = doc?.defaultView || globalThis;
  if (typeof dialog.dispatchEvent === 'function' &&
      typeof win.Event === 'function') {
    const ev = new win.Event('cancel', { cancelable: true });
    dialog.dispatchEvent(ev);
    if (ev.defaultPrevented) {
      return;
    }
  }
  closeFormDialog(doc);
}

function resetDialogDrag(dialog, springBack) {
  if (!dialog.style) {
    return;
  }
  if (!springBack) {
    dialog.style.transition = '';
    dialog.style.transform = '';
    return;
  }
  dialog.style.transition = 'transform 200ms var(--ease)';
  dialog.style.transform = 'translateY(0)';
  setTimeout(() => {
    dialog.style.transition = '';
    dialog.style.transform = '';
  }, 210);
}

export function shouldStartDialogDrag(zone, scrollTop) {
  if (zone === '.dialog-head') {
    return true;
  }
  return zone === '.dialog-body' && scrollTop <= 0;
}

function resolveTouchZone(target) {
  if (target?.closest?.('.dialog-head')) {
    return '.dialog-head';
  }
  return target?.closest?.('.dialog-body') ? '.dialog-body' : '';
}

function applyDialogOffset(dialog, dy) {
  if (dialog.style) {
    dialog.style.transform = `translateY(${Math.min(dy, 240)}px)`;
  }
}

function createDragFrameScheduler(dialog, doc) {
  const win = doc?.defaultView || globalThis;
  let rafId = null;
  let pendingDy = 0;
  return {
    schedule(dy, isDragging) {
      pendingDy = dy;
      if (typeof win.requestAnimationFrame !== 'function') {
        applyDialogOffset(dialog, pendingDy);
        return;
      }
      if (rafId !== null) {
        return;
      }
      rafId = win.requestAnimationFrame(() => {
        rafId = null;
        if (isDragging()) {
          applyDialogOffset(dialog, pendingDy);
        }
      });
    },
    cancel() {
      if (rafId !== null) {
        win.cancelAnimationFrame?.(rafId);
      }
      rafId = null;
    }
  };
}

function beginDialogDrag(dialog, ev) {
  const t = ev.touches?.[0];
  const scrollTop = dialog.querySelector?.('.dialog-body')?.scrollTop || 0;
  const ok = t && shouldStartDialogDrag(resolveTouchZone(ev.target), scrollTop);
  if (!ok) {
    return null;
  }
  if (dialog.style) {
    dialog.style.transition = 'none';
  }
  return { x: t.clientX, y: t.clientY, moved: false };
}

function createDialogDragController(dialog, doc) {
  let drag = null;
  const frames = createDragFrameScheduler(dialog, doc);
  const onStart = (ev) => {
    drag = beginDialogDrag(dialog, ev);
  };
  const onMove = (ev) => {
    const t = ev.touches?.[0];
    if (!drag || !t) {
      return;
    }
    const dy = t.clientY - drag.y;
    if (dy > 6 && dy > Math.abs(t.clientX - drag.x)) {
      drag.moved = true;
      frames.schedule(dy, () => Boolean(drag));
    }
  };
  const onEnd = (ev) => {
    frames.cancel();
    const t = ev.changedTouches?.[0];
    const cur = drag;
    drag = null;
    if (!cur || !t) {
      resetDialogDrag(dialog, Boolean(cur?.moved));
      return;
    }
    const dy = t.clientY - cur.y;
    if (dy >= SWIPE_MIN_PX &&
        dy > Math.abs(t.clientX - cur.x) * SWIPE_RATIO) {
      resetDialogDrag(dialog, false);
      requestGuardedClose(dialog, doc);
      return;
    }
    resetDialogDrag(dialog, cur.moved);
  };
  return { onStart, onMove, onEnd };
}

function isOutsideDialog(ev, dialog) {
  const r = dialog.getBoundingClientRect?.();
  if (!r) {
    return false;
  }
  return ev.clientX < r.left || ev.clientX > r.right ||
    ev.clientY < r.top || ev.clientY > r.bottom;
}

export function bindDialogBackdropAndSwipe(doc) {
  const dialog = doc.querySelector('#form-dialog');
  if (!dialog) {
    return;
  }
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (ev) => {
    pressedOutside = isOutsideDialog(ev, dialog);
  });
  dialog.addEventListener('pointerup', (ev) => {
    if (pressedOutside && isOutsideDialog(ev, dialog)) {
      requestGuardedClose(dialog, doc);
    }
    pressedOutside = false;
  });
  const ctl = createDialogDragController(dialog, doc);
  dialog.addEventListener('touchstart', ctl.onStart, { passive: true });
  dialog.addEventListener('touchmove', ctl.onMove, { passive: true });
  dialog.addEventListener('touchend', ctl.onEnd, { passive: true });
  dialog.addEventListener('touchcancel', ctl.onEnd, { passive: true });
}
