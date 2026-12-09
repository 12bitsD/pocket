import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { renderInlineMarkdown } from '../src/domain/blocks.js';
import {
  MathEngine,
  mathEngine,
  normalizeMathSource
} from '../src/domain/math-engine.js';
import { READ_RENDERERS } from '../src/ui/block-renderers.js';

test('KaTeX renders math, CJK metrics and fullwidth input', async () => {
  await mathEngine.warmup();
  const frac = mathEngine.render('\\sum_{i=1}^{n} \\frac{x_i}{n}');
  assert.match(frac, /class="katex"/);
  assert.match(frac, /mfrac/);

  const stretchy = mathEngine.render(
    '\\left(\\frac{a}{b}\\right) + \\mathbb{R} + \\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}'
  );
  assert.doesNotMatch(stretchy, /katex-error/);

  const cjk = mathEngine.render('x_{\\text{最大值}} + z_{常数}', {
    displayMode: true
  });
  assert.match(cjk, /最大值/);
  assert.match(cjk, /常数/);
  assert.doesNotMatch(cjk, /katex-error/);

  assert.equal(
    normalizeMathSource('f（x）＝1，\\text{（保留）}'),
    'f(x)=1,\\text{（保留）}'
  );
  assert.equal(
    normalizeMathSource('z_{常数}'),
    'z_{\\text{常数}}'
  );
  const fw = renderInlineMarkdown('当 $f（x）＝x²＋1$ 时');
  assert.match(fw, /class="katex"/);

  const block = READ_RENDERERS.math({ id: 'm1', text: 'E = mc^2' });
  assert.match(block, /math-track/);
  assert.match(block, /math-tag/);
});

test('KaTeX engine bounds expansion DoS, blocks untrusted protocols and caps LRU', async () => {
  const engine = new MathEngine();
  await engine.warmup();

  const t0 = performance.now();
  engine.render('\\def\\a{\\a}\\a');
  assert.ok(performance.now() - t0 < 1500);

  const xss = engine.render('\\href{javascript:alert(1)}{click}');
  assert.doesNotMatch(xss, /javascript:/i);

  for (let i = 0; i < 560; i += 1) {
    engine.render(`x_{${i}}`);
  }
  assert.ok(engine.cache.size <= 500);
});

test('math font bundle stays WOFF2-only within 200KB budget', () => {
  const assetsDir = new URL('../dist/assets/', import.meta.url).pathname;
  if (!existsSync(assetsDir)) {
    return;
  }
  const files = readdirSync(assetsDir);
  const legacy = files.filter((f) => /\.(woff|ttf|otf)$/i.test(f));
  assert.deepEqual(legacy, []);

  const mathFonts = files.filter((f) => /^KaTeX_.*\.woff2$/i.test(f));
  assert.ok(mathFonts.length > 0 && mathFonts.length <= 12);
  const bytes = mathFonts.reduce(
    (sum, f) => sum + statSync(join(assetsDir, f)).size,
    0
  );
  assert.ok(bytes <= 200 * 1024, `math fonts=${bytes} bytes`);
});
