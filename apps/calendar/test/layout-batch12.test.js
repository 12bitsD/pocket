import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import { buildAgentDialogHtml } from '../src/ui/dialogs.js';
import { buildIconSpriteHtml, PLUS_ICON } from '../src/ui/icons.js';
import { buildAgentsSectionHtml } from '../src/ui/settings-device.js';
import { renderSettingsView } from '../src/ui/settings-view.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const tokens = readFileSync(
  new URL('../../../packages/design-system/tokens.css', import.meta.url),
  'utf8'
);

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = { ...store.getState(), ...patch };
  store.destroy();
  return st;
}

test('icons use shared svg sprite symbols instead of repeating paths', () => {
  const sprite = buildIconSpriteHtml();
  assert.match(sprite, /<symbol id="icon-plus"/);
  assert.match(sprite, /<symbol id="icon-check"/);
  assert.match(PLUS_ICON, /<use href="#icon-plus"/);
  assert.equal(PLUS_ICON.includes('M12 5v14'), false);
});

test('month view ships split-pane structure for landscape >=768px', () => {
  const html = renderMonthView(makeState(), true, '', { prefs: {} });
  assert.match(html, /class="[^"]*month-split/);
  assert.match(html, /class="month-cal-pane"/);
  assert.match(html, /class="month-day-pane"/);
  assert.match(css, /@media \(min-width: 768px\)/);
  assert.match(css, /\.month-split\s*\{[^}]*grid-template-columns:/);
});

test('short landscape, large font, and wide phone fallbacks exist', () => {
  assert.match(css, /@media \(min-width: 561px\) and \(max-height: 639px\)/);
  assert.match(css, /@media \(min-width: 400px\) and \(max-width: 560px\)/);
  assert.match(css, /\.topbar\s*\{[^}]*flex-wrap:\s*nowrap/);
  assert.match(css, /\.picker-wheel-col\s*\{[^}]*18%, #000 82%/);
  assert.match(css, /\.top-actions::after/);
});

test('settings groups appearance vs updates and shows space summary', () => {
  const html = renderSettingsView(makeState(), {});
  assert.match(html, /class="space-summary"/);
  assert.match(html, /外观与偏好/);
  assert.match(html, /class="settings-group"/);
});

test('agent dialog marks readonly id and loading agents show skeleton', () => {
  const dlg = buildAgentDialogHtml(
    makeState({
      agents: [{
        agent_id: '@work', name: '工作', endpoint_url: 'https://a.test',
        active: true
      }]
    }),
    '@work'
  );
  assert.match(dlg, /readonly-input/);
  assert.match(dlg, /aria-readonly="true"/);

  const loading = buildAgentsSectionHtml(
    makeState({ agents: [], adminLoading: true }), true
  );
  assert.match(loading, /agent-skeleton/);
  assert.equal(loading.includes('尚未绑定'), false);

  const empty = buildAgentsSectionHtml(makeState({ agents: [] }), true);
  assert.match(empty, /尚未绑定/);
  assert.equal(empty.includes('绑定首个 Agent'), false);
});

test('dark OLED tokens soften vermilion and add surface step', () => {
  const darkBlock = tokens.slice(tokens.indexOf('data-theme="black"'));
  assert.match(darkBlock, /--vermilion:\s*#df5b40/);
  assert.match(darkBlock, /--surface-2:\s*#24211d/);
  assert.match(css, /\.readonly-input/);
});
