import { SWIPE_MIN_PX, SWIPE_RATIO } from './gesture-constants.js';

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

function createDialogDragController(dialog) {
  let drag = null;
  const onStart = (ev) => {
    const t = ev.touches?.[0];
    const zone = resolveTouchZone(ev.target);
    const body = dialog.querySelector?.('.dialog-body');
    const ok = t && shouldStartDialogDrag(zone, body?.scrollTop || 0);
    drag = ok ? { x: t.clientX, y: t.clientY, moved: false } : null;
    if (drag && dialog.style) {
      dialog.style.transition = 'none';
    }
  };
  const onMove = (ev) => {
    const t = ev.touches?.[0];
    if (!drag || !t) {
      return;
    }
    const dy = t.clientY - drag.y;
    if (dy > 6 && dy > Math.abs(t.clientX - drag.x)) {
      drag.moved = true;
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => applyDialogOffset(dialog, dy));
      } else {
        applyDialogOffset(dialog, dy);
      }
    }
  };
  const onEnd = (ev) => {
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
      dialog.close?.();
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
      dialog.close?.();
    }
    pressedOutside = false;
  });
  const ctl = createDialogDragController(dialog);
  dialog.addEventListener('touchstart', ctl.onStart, { passive: true });
  dialog.addEventListener('touchmove', ctl.onMove, { passive: true });
  dialog.addEventListener('touchend', ctl.onEnd, { passive: true });
  dialog.addEventListener('touchcancel', ctl.onEnd, { passive: true });
}
