import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildTimeWheelHtml } from '../src/ui/picker-views.js';
import { buildTimeEditorHtml } from '../src/ui/inline-editors.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import { handleItemDetailClick } from '../src/ui/item-detail.js';

const STATE = {
  mode: 'demo',
  todayIso: '2026-12-04',
  isLocalDevice: true,
  masterEvents: [],
  todos: []
};

test('wheel items use roving tabindex so tab order stays lean', () => {
  const html = buildTimeWheelHtml('qc-time', '08:00', { presets: [] });
  const tabbable = html.match(/tabindex="0"/g) || [];
  const untabbable = html.match(/tabindex="-1"/g) || [];
  assert.equal(tabbable.length, 2, 'one tabbable item per wheel column');
  assert.equal(untabbable.length, 34, 'other ticks skipped in tab');
});

test('inline time editor drops duplicate steppers when wheel is open', () => {
  const draft = { time_hhmm: '08:00', end_hhmm: '09:00' };
  const closed = buildTimeEditorHtml(draft, {
    timeTarget: 'start',
    wheelOpen: false
  });
  const open = buildTimeEditorHtml(draft, {
    timeTarget: 'start',
    wheelOpen: true
  });
  assert.equal((closed.match(/data-inline-step="/g) || []).length, 2);
  assert.equal((open.match(/data-inline-step="/g) || []).length, 2);
  assert.match(open, /class="step-chip[^"]*inline-range-btn/);
});

test('inline detail hides bottom action row while editing', () => {
  const ev = {
    event_id: 'ev1',
    event_date: '2026-12-04',
    start_hhmm: '08:00',
    end_hhmm: '09:00',
    title: '周会',
    repeat_rule: 'none',
    reminder_policy: 'notify',
    reminder_offset_minutes: 10
  };
  const idleHtml = buildItemDetailHtml('event', ev, STATE, {
    inlineEdit: null
  });
  const editHtml = buildItemDetailHtml('event', ev, STATE, {
    inlineEdit: {
      key: 'event:ev1',
      mode: 'time',
      draft: { time_hhmm: '08:00', end_hhmm: '09:00' }
    }
  });
  assert.ok(idleHtml.includes('data-detail-action="delete"'));
  assert.equal(editHtml.includes('data-detail-action="delete"'), false);
});

test('recurring delete requires scope confirmation before removing', () => {
  const calls = [];
  const ui = {
    expandedItemKey: 'event:ev_rec@2026-12-04',
    inlineEdit: null,
    pendingConfirm: null,
    doc: { querySelector: () => null },
    store: {
      getState: () => ({
        ...STATE,
        masterEvents: [{
          event_id: 'ev_rec',
          event_date: '2026-12-04',
          start_hhmm: '08:00',
          end_hhmm: '09:00',
          title: '每日站会',
          repeat_rule: 'daily',
          reminder_policy: 'notify'
        }]
      }),
      removeEvent: (id) => {
        calls.push(id);
        return Promise.resolve({});
      }
    },
    render() {}
  };
  const btn = { dataset: { detailAction: 'delete' } };
  const closest = (s) => (s === '[data-detail-action]' ? btn : null);
  const ev = { target: { closest } };
  handleItemDetailClick(ui, ev);
  assert.equal(calls.length, 0, 'does not silently delete whole series');
  assert.equal(ui.pendingConfirm?.kind, 'recurring-delete');
});

test('danger buttons have explicit vermilion styling in design system', () => {
  const css = readFileSync(
    new URL('../../../packages/design-system/terminal.css', import.meta.url),
    'utf8'
  );
  assert.match(css, /\.cmd-quiet\.danger\s*\{[^}]*var\(--vermilion\)/);
});
