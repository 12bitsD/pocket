import assert from 'node:assert/strict';
import test from 'node:test';

import { bindDialogBackdropAndSwipe } from '../src/ui/dialog-gestures.js';

test('padding clicks keep dialog open; outside press+release closes', () => {
  const listeners = {};
  let closed = 0;
  const dialog = {
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    getBoundingClientRect: () => ({
      left: 100, right: 300, top: 400, bottom: 800
    }),
    close: () => {
      closed += 1;
    }
  };
  bindDialogBackdropAndSwipe({ querySelector: () => dialog });

  // Click on dialog's own padding (target === dialog, but inside rect)
  listeners.pointerdown({ target: dialog, clientX: 110, clientY: 410 });
  listeners.pointerup({ target: dialog, clientX: 110, clientY: 410 });
  assert.equal(closed, 0, 'padding click keeps dialog open');

  // Drag selecting text ending outside must NOT close
  listeners.pointerdown({ target: {}, clientX: 200, clientY: 500 });
  listeners.pointerup({ target: dialog, clientX: 50, clientY: 500 });
  assert.equal(closed, 0, 'inside press + outside release keeps open');

  // Genuine backdrop press + release outside closes
  listeners.pointerdown({ target: dialog, clientX: 50, clientY: 200 });
  listeners.pointerup({ target: dialog, clientX: 50, clientY: 200 });
  assert.equal(closed, 1);
});
