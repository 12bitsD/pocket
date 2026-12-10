import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { searchNotes } from '../src/domain/blocks.js';
import { computeDagRanks } from '../src/domain/dag-layout.js';
import { renderMermaidSvg } from '../src/domain/math-diagram.js';
import { diffInlineText } from '../src/domain/text-diff.js';
import { planCjkSpacing } from '../src/ui/cjk-spacing.js';
import { computeImageBox } from '../src/ui/image-layout.js';

test('planCjkSpacing adds pads only at tight CJK-Latin boundaries', () => {
  assert.deepEqual(planCjkSpacing('的Transformer模型'), [
    { text: '的' },
    { text: 'Transformer', padStart: true, padEnd: true },
    { text: '模型' }
  ]);
  const mixed = planCjkSpacing('使用 API。已有 TCP/IP 空格');
  assert.deepEqual(mixed, [
    { text: '使用 ' },
    { text: 'API', padStart: false, padEnd: false },
    { text: '。已有 ' },
    { text: 'TCP/IP', padStart: false, padEnd: false },
    { text: ' 空格' }
  ]);
  const quoted = planCjkSpacing('“quoted”');
  assert.ok(quoted.every((p) => !p.padStart && !p.padEnd));
});

test('computeImageBox respects DPR logical width and tall shots', () => {
  const shot = computeImageBox({ width: 1080, height: 2600, dpr: 3 }, 340);
  assert.equal(shot.logicalWidth, 340);
  assert.equal(shot.isTall, true);

  const smallIcon = computeImageBox({ width: 480, height: 240, dpr: 3 }, 680);
  assert.equal(smallIcon.logicalWidth, 160);
  assert.equal(smallIcon.isTall, false);
});

test('DAG layout breaks cycles and parses CJK node IDs', () => {
  const nodes = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  const ranks = computeDagRanks(nodes, [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'C' },
    { from: 'C', to: 'B' }
  ]);
  assert.ok(Math.max(...ranks.values()) <= 2);

  const svg = renderMermaidSvg('graph TD\n开始 --> 处理 --> 结束');
  assert.match(svg, /<svg/);
  assert.match(svg, /开始/);
  assert.match(svg, /结束/);
});

function hexToRgb(h) {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
}

function lum(rgb) {
  const f = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb.map(f);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function wcag(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function apcaAbs(fg, bg) {
  const toY = (rgb) => {
    const [r, g, b] = rgb.map((c) => c ** 2.4);
    return 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  };
  const soft = (y) => (y < 0.022 ? y + (0.022 - y) ** 1.414 : y);
  const yt = soft(toY(fg));
  const yb = soft(toY(bg));
  const s = yb > yt
    ? (yb ** 0.56 - yt ** 0.57) * 1.14 - 0.027
    : (yb ** 0.65 - yt ** 0.62) * 1.14 + 0.027;
  return Math.abs(s * 100);
}

test('all 5 themes pass WCAG and APCA gates for ink and accent text', () => {
  const css = readFileSync(
    new URL(
      '../../../packages/design-system/notes-themes.css',
      import.meta.url
    ),
    'utf8'
  ).split('@media print')[0];
  const blocks = css
    .split(/\n(?=:root|body\[data-note-theme=)/)
    .filter((b) => b.includes('--paper:'));
  assert.equal(blocks.length, 5);
  for (const block of blocks) {
    const vars = Object.fromEntries(
      [...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [
        m[1],
        m[2]
      ])
    );
    const surfaces = ['paper', 'card', 'subtle'].map((k) => hexToRgb(vars[k]));
    const gates = [
      ['ink', 7, 75],
      ['ink-2', 5.5, 65],
      ['ink-3', 5.0, 58],
      ['vermilion-ink', 4.8, 58],
      ['pine-ink', 4.8, 58]
    ];
    for (const [token, minWcag, minApca] of gates) {
      const fg = hexToRgb(vars[token]);
      for (const bg of surfaces) {
        const label = `${block.slice(0, 32)} ${token}`;
        const ratio = wcag(fg, bg).toFixed(2);
        const lc = apcaAbs(fg, bg).toFixed(1);
        assert.ok(wcag(fg, bg) >= minWcag, `${label} WCAG=${ratio}`);
        assert.ok(apcaAbs(fg, bg) >= minApca, `${label} APCA=${lc}`);
      }
    }
  }
});

test('CJK search and word-level diff handle mixed prose', () => {
  const notes = [
    {
      note_id: 'n1',
      kind: 'doc',
      title: '研究',
      tags: [],
      blocks: [{ id: 'b1', kind: 'paragraph', text: '机器学习与深度学习的关系' }]
    }
  ];
  assert.equal(searchNotes(notes, '机器 学习').length, 1);

  const spans = diffInlineText(
    '我们今天讨论排版算法设计。',
    '我们明天讨论排版规范设计。'
  );
  const changed = spans
    .filter((s) => s.op !== 'eq')
    .map((s) => s.text)
    .join('');
  assert.ok(changed.includes('今天') || changed.includes('今'));
  const kept = spans.filter((s) => s.op === 'eq').map((s) => s.text).join('');
  assert.ok(kept.includes('讨论'));
});

test('Android PocketNotesPlugin exposes native PrintManager PDF bridge', () => {
  const kt = readFileSync(
    new URL(
      '../android/app/src/main/java/com/pocket/notes/PocketNotesPlugin.kt',
      import.meta.url
    ),
    'utf8'
  );
  assert.match(kt, /fun printDocument\(call: PluginCall\)/);
  assert.match(kt, /createPrintDocumentAdapter/);
  assert.match(kt, /ISO_A4\.asLandscape\(\)/);
  assert.match(kt, /ISO_A4\.asPortrait\(\)/);
});
