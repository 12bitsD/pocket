import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildIcsExport,
  findNextFreeSlot,
  formatLunarShort,
  searchScheduleItems
} from '../src/domain/schedule-tools.js';
import { buildComponentGalleryHtml } from '../src/ui/component-gallery.js';

const RES = '../android/app/src/main/res/';
const KT = '../android/app/src/main/java/com/pocket/calendar/';

function readRel(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

test('findNextFreeSlot skips past time and overlapping events', () => {
  const events = [
    { instance_date: '2026-12-04', start_hhmm: '09:00', end_hhmm: '10:00' },
    { instance_date: '2026-12-04', start_hhmm: '10:30', end_hhmm: '11:30' }
  ];
  const nowMs = new Date(2026, 11, 4, 8, 40).getTime();
  const slot = findNextFreeSlot(events, '2026-12-04', 30, nowMs);
  assert.deepEqual(slot, { start: '10:00', end: '10:30' });
  const late = findNextFreeSlot(events, '2026-12-04', 60, nowMs);
  assert.deepEqual(late, { start: '11:30', end: '12:30' });
});

test('searchScheduleItems matches title, location and tags', () => {
  const state = {
    masterEvents: [{
      event_id: 'e1',
      title: '产品周会',
      location: '望月楼',
      event_date: '2026-12-04',
      start_hhmm: '09:00',
      end_hhmm: '10:00'
    }],
    todos: [{
      todo_id: 't1',
      text: '整理季报',
      tags: ['工作'],
      assignee: '@me'
    }]
  };
  assert.equal(searchScheduleItems(state, '望月')[0].id, 'e1');
  assert.equal(searchScheduleItems(state, '#工作')[0].id, 't1');
  assert.equal(searchScheduleItems(state, '不存在').length, 0);
});

test('lunar label uses built-in chinese calendar without deps', () => {
  const label = formatLunarShort('2026-12-04');
  assert.ok(label.length >= 2);
  assert.equal(/^\d/.test(label), false);
});

test('ICS export escapes text and uses CRLF', () => {
  const ics = buildIcsExport([{
    event_id: 'e1',
    title: '晨会, 周一; 备注',
    event_date: '2026-12-04',
    start_hhmm: '08:00',
    end_hhmm: '09:00',
    repeat_rule: 'none'
  }]);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('SUMMARY:晨会\\, 周一\\; 备注'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
});

test('component gallery renders states with at most one hero', () => {
  const html = buildComponentGalleryHtml();
  assert.ok(html.includes('switch-thin'));
  assert.ok(html.includes('cmd-primary'));
  assert.ok((html.match(/class="hero"/g) || []).length <= 1);
});

test('CSS tokens extracted, no transition:all, single-hand rules', () => {
  const css = readRel('../../../packages/design-system/terminal.css');
  const tokensUrl = new URL(
    '../../../packages/design-system/tokens.css', import.meta.url
  );
  assert.equal(existsSync(tokensUrl), true);
  assert.match(css, /@import ["']\.\/tokens\.css["']/);
  assert.equal(css.includes('transition: all'), false);
  assert.match(css, /\.toast\s*\{[^}]*max-inline-size:\s*320px/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*?inset-block-end:\s*0/);
});

test('Android home widget and static shortcuts are registered', () => {
  const widgetKt = new URL(`${KT}PocketWidgetProvider.kt`, import.meta.url);
  const infoRel = `${RES}xml/pocket_widget_info.xml`;
  const widgetXml = new URL(infoRel, import.meta.url);
  const shortcutsXml = new URL(`${RES}xml/shortcuts.xml`, import.meta.url);
  assert.equal(existsSync(widgetKt), true);
  assert.equal(existsSync(widgetXml), true);
  assert.equal(existsSync(shortcutsXml), true);
  const manifest = readRel('../android/app/src/main/AndroidManifest.xml');
  assert.ok(manifest.includes('PocketWidgetProvider'));
  assert.ok(manifest.includes('xml/shortcuts'));
});
