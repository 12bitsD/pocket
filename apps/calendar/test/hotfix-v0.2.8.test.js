import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { stepTimeMinutes } from '../src/ui/pickers.js';
import {
  computeWheelTargetScrollTop,
  findClosestWheelIndex
} from '../src/ui/picker-views.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { buildQuickCardHtml } from '../src/ui/quick-card-view.js';
import { buildMoreMenuHtml } from '../src/ui/underlay.js';

const STATE = {
  mode: 'demo',
  page: 'agenda',
  todayIso: '2026-12-04',
  selectedDate: '2026-12-04',
  masterEvents: [],
  todos: [],
  agents: []
};

function renderCard(card) {
  return buildQuickCardHtml({
    quickCard: card,
    store: { getState: () => STATE }
  });
}

test('creating a new event allows switching to todo or alarm', () => {
  const card = buildQuickCardModel(STATE, 'event', null);
  card.routeMenuOpen = true;
  const html = renderCard(card);
  assert.ok(html.includes('data-qc-route="none"'));
  assert.ok(html.includes('data-qc-route="@me"'));
  assert.ok(html.includes('data-qc-route="event"'));
});

test('editing an existing event still locks cross-type route menu', () => {
  const st = {
    ...STATE,
    masterEvents: [{
      event_id: 'ev1',
      event_date: '2026-12-04',
      start_hhmm: '08:00',
      end_hhmm: '09:00',
      title: '周会'
    }]
  };
  const card = buildQuickCardModel(st, 'event', 'ev1');
  card.routeMenuOpen = true;
  const html = buildQuickCardHtml({
    quickCard: card,
    store: { getState: () => st }
  });
  assert.equal(html.includes('data-qc-route='), false);
});

test('production more menu hides internal component gallery', () => {
  const html = buildMoreMenuHtml(STATE, {});
  assert.equal(html.includes('data-open-gallery'), false);
  assert.ok(html.includes('data-open-search'));
});

test('wheel geometry self-calibrates from real element metrics', () => {
  const items = [
    { offsetTop: 80, offsetHeight: 40 },
    { offsetTop: 120, offsetHeight: 40 },
    { offsetTop: 160, offsetHeight: 40 }
  ];
  const top = computeWheelTargetScrollTop(items[1], { clientHeight: 160 });
  assert.equal(top, 60, '120 - (160 - 40)/2');
  const idx = findClosestWheelIndex(items, 62, { clientHeight: 160 });
  assert.equal(idx, 1);
  assert.equal(stepTimeMinutes('08:00', 5), '08:05');
});

test('CSS hotfixes: flex range buttons, opaque menu, flat hero detail', () => {
  const css = readFileSync(
    new URL('../../../packages/design-system/terminal.css', import.meta.url),
    'utf8'
  );
  assert.match(css, /\.inline-range-btn\s*\{[^}]*display:\s*inline-flex/);
  assert.match(css, /\.more-menu\s*\{[^}]*background:\s*var\(--paper\)/);
  const heroRule = /\.hero \.inline-detail\s*\{[^}]*background:\s*transparent/;
  assert.match(css, heroRule);
  const band = /\.picker-wheel-band\s*\{([^}]*)\}/.exec(css)?.[1] || '';
  assert.equal(band.includes('translateY'), false);
  assert.match(band, /margin-block:\s*auto/);
});
