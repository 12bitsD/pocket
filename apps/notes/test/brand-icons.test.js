import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { buildBrandAssets } from '../../../scripts/build-brand-icons.mjs';
import { SLASH_COMMANDS } from '../src/domain/command-catalog.js';
import { ICONS } from '../src/ui/icons.js';

const ROOT = new URL('../../../', import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('Web favicons and app icons are pure vector without font text', () => {
  for (const app of ['notes', 'calendar']) {
    for (const name of ['favicon.svg', 'icon.svg']) {
      const svg = read(`apps/${app}/public/${name}`);
      assert.match(svg, /^<svg /);
      assert.ok(!svg.includes('<text'), `${app}/${name} must not use <text>`);
      assert.match(svg, /#C44326/i, 'signature vermilion seal/ribbon');
    }
  }
  const manifest = JSON.parse(read('apps/notes/public/manifest.webmanifest'));
  assert.equal(manifest.name, 'Pocket Papers');
  assert.equal(manifest.icons[0].src, './icon.svg');
});

test('Android adaptive, monochrome, and status icons exist for both', () => {
  for (const app of ['notes', 'calendar']) {
    const base = `apps/${app}/android/app/src/main/res/drawable`;
    const fg = read(`${base}/ic_launcher_foreground.xml`);
    const mono = read(`${base}/ic_launcher_monochrome.xml`);
    const stat = read(`${base}/ic_stat_pocket.xml`);
    assert.match(fg, /viewportWidth="108"/);
    assert.ok(!fg.includes('url(#'), 'Android XML must inline gradients');
    assert.match(mono, /android:fillType="evenOdd"/);
    assert.match(stat, /viewportWidth="24"/);
  }
});

test('Brand asset generator is deterministic and idempotent', () => {
  const target = 'apps/notes/public/icon.svg';
  const before = read(target);
  buildBrandAssets();
  assert.equal(read(target), before);
});

function collectIconKeys(dir, used) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectIconKeys(full, used);
    } else if (entry.name.endsWith('.js')) {
      const text = readFileSync(full, 'utf8');
      for (const m of text.matchAll(/ICONS\.([a-zA-Z0-9_]+)/g)) {
        used.add(m[1]);
      }
    }
  }
}

test('Papers icon library covers every call site and slash command', () => {
  const used = new Set(SLASH_COMMANDS.map((c) => c.icon));
  collectIconKeys(join(ROOT, 'apps/notes/src'), used);
  for (const key of used) {
    assert.ok(ICONS[key], `missing ICONS.${key}`);
  }
  assert.ok(Object.keys(ICONS).length >= 35);
});
