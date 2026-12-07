import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildAppUpdateBannerHtml } from '../src/native/update-bridge.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const tokens = readFileSync(
  new URL('../../../packages/design-system/tokens.css', import.meta.url),
  'utf8'
);
const fonts = readFileSync(
  new URL('../../../packages/design-system/fonts.css', import.meta.url),
  'utf8'
);
const indexHtml = readFileSync(
  new URL('../index.html', import.meta.url),
  'utf8'
);

function ruleBody(selector) {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const names = m[1].split(',').map((s) => s.trim());
    if (names.includes(selector)) {
      return m[2];
    }
  }
  return '';
}

test('update notes use SVG icon instead of Unicode disclosure glyphs', () => {
  const html = buildAppUpdateBannerHtml({
    isNativeAndroid: true,
    appUpdate: { version_name: '0.2.9', notes: '修复闹钟' }
  });
  assert.match(html, /update-notes[\s\S]*<svg/);
  assert.equal(css.includes('content: "▸'), false);
  assert.equal(css.includes('content: "▾'), false);
});

test('outside month cells stay readable without 0.28 opacity', () => {
  const body = ruleBody('.cal-cell.outside');
  assert.equal(body.includes('0.28'), false);
  assert.match(body, /color:\s*var\(--ink-3\)/);
});

test('Chinese titles drop negative tracking and lunar text is legible', () => {
  assert.match(ruleBody('.hero-event-title'), /letter-spacing:\s*0/);
  assert.match(ruleBody('.cal-month-label'), /letter-spacing:\s*0/);
  const lunar = ruleBody('.cal-lunar');
  assert.equal(lunar.includes('scale('), false);
  assert.match(lunar, /font-size:\s*(10(\.[5-9])?|1[1-9])px/);
});

test('vh fallback, hover gating, forced colors, and focus ring exist', () => {
  const phone = ruleBody('.phone');
  assert.match(phone, /block-size:\s*min\(860px, calc\(100vh - 28px\)\)/);
  assert.match(phone, /100dvh/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /dialog::backdrop\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /text-autospace:\s*normal/);
  assert.match(
    ruleBody('.cmd-primary:focus-visible'),
    /box-shadow:[^;]*var\(--paper\)/
  );
});

test('design tokens expose spacing, radius, and font-weight scales', () => {
  assert.match(tokens, /--sp-1:\s*4px/);
  assert.match(tokens, /--sp-4:\s*16px/);
  assert.match(tokens, /--r-md:\s*8px/);
  assert.match(tokens, /--fw-light:\s*300/);
});

test('fonts include unicode-ranged latin-ext and preload hero mono 300', () => {
  assert.match(fonts, /latin-ext-300-normal\.woff2/);
  assert.match(fonts, /unicode-range:/);
  assert.match(indexHtml, /rel="preload"[^>]*ibm-plex-mono-latin-300/);
});
