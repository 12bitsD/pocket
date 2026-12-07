import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildMonthCells } from '../src/domain/date-time.js';
import { shiftPanelMonthKeepingDay } from '../src/ui/date-panel-controller.js';
import {
  buildCreateActionSheetHtml,
  buildRowActionSheetHtml,
  resolveTrackpadMonthDelta,
  shouldCollapseComposerOnScroll
} from '../src/ui/action-sheet.js';
import { resolveHeroHeadLabel } from '../src/ui/agenda-hero.js';
import { resetContentScrollOnPageChange } from '../src/ui/mobile-ux.js';
import { describeEventEndClampHint } from '../src/ui/quick-card-time.js';
import { buildWeekStartRowHtml } from '../src/ui/settings-view.js';

const require = createRequire(import.meta.url);
const { checkA11yContrast } = require('../../../scripts/check-apps.js');
const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const tokens = readFileSync(
  new URL('../../../packages/design-system/tokens.css', import.meta.url),
  'utf8'
);

test('long-press action sheets offer quick create and row actions', () => {
  const create = buildCreateActionSheetHtml();
  assert.match(create, /data-sheet-create="@me"/);
  assert.match(create, /data-sheet-create="none"/);

  const row = buildRowActionSheetHtml('event', {
    event_id: 'e1', title: '站会 <b>'
  });
  assert.match(row, /data-sheet-copy="站会 &lt;b&gt;"/);
  assert.match(row, /data-sheet-postpone="event:e1"/);
  assert.match(row, /data-sheet-to-todo="e1"/);
});

test('cross-midnight cap explains 23:45 limit and leap day clamps', () => {
  assert.match(describeEventEndClampHint('23:30', '23:45'), /23:45/);
  assert.match(describeEventEndClampHint('23:30', '23:45'), /跨午夜/);
  assert.equal(describeEventEndClampHint('09:00', '10:00'), '');
  assert.equal(
    shiftPanelMonthKeepingDay('2024-02-29', 2025, 1),
    '2025-02-28'
  );
});

test('ongoing hero flags ending-soon above 90 percent', () => {
  assert.match(resolveHeroHeadLabel(95, '5m'), /即将结束/);
  assert.match(resolveHeroHeadLabel(40, '30m'), /进行中/);
});

test('scroll collapse and trackpad horizontal swipe resolve cleanly', () => {
  assert.equal(shouldCollapseComposerOnScroll(120, 80, true), true);
  assert.equal(shouldCollapseComposerOnScroll(90, 80, true), false);
  assert.equal(shouldCollapseComposerOnScroll(120, 80, false), false);
  assert.equal(resolveTrackpadMonthDelta(60, 4), 1);
  assert.equal(resolveTrackpadMonthDelta(-60, 4), -1);
  assert.equal(resolveTrackpadMonthDelta(10, 40), 0);
});

test('week start option supports Sunday grids and settings row', () => {
  const sunCells = buildMonthCells(2026, 11, 0);
  const monCells = buildMonthCells(2026, 11, 1);
  assert.equal(sunCells[0].iso, '2026-11-29');
  assert.equal(monCells[0].iso, '2026-11-30');
  assert.equal(monCells.length, buildMonthCells(2026, 11).length);
  const row = buildWeekStartRowHtml('sun');
  assert.match(row, /data-set-week-start="sun" aria-pressed="true"/);
});

test('CSS adds busy pulse dot, nav paper ripple, and mini-day well', () => {
  assert.match(css, /button\[aria-busy="true"\]::after/);
  assert.match(css, /\.nav-item:active[^{]*\{[^}]*radial-gradient/);
  assert.match(
    css, /\.mini-days button\.on\s*\{[^}]*background:\s*var\(--well\)/
  );
});

test('switching to a different page resets content scroll to top', () => {
  const content = { scrollTop: 180 };
  const doc = {
    querySelector: (s) => (s === '#content' ? content : null)
  };
  resetContentScrollOnPageChange(doc, 'month', 'settings');
  assert.equal(content.scrollTop, 0);
  content.scrollTop = 64;
  resetContentScrollOnPageChange(doc, 'agenda', 'agenda');
  assert.equal(content.scrollTop, 64);
});

test('a11y contrast gate verifies AA for ink levels in both themes', () => {
  assert.doesNotThrow(() => checkA11yContrast(tokens));
  const bad = tokens.replace('--ink-3: #6e675c', '--ink-3: #d8d2c6');
  assert.throws(() => checkA11yContrast(bad), /contrast/);
});
