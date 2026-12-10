import test from 'node:test';
import assert from 'node:assert/strict';

import { renderInlineMarkdown } from '../src/domain/blocks.js';
import { inlinePlainText } from '../src/domain/inline-tokens.js';
import { splitTableRow } from '../src/domain/table-cells.js';
import { paperExcerpt } from '../src/domain/papers.js';
import {
  computeMeasureEm,
  computeNumberingPlan,
  detectNumericColumns
} from '../src/domain/typography.js';
import { cleanCaptionText } from '../src/ui/block-renderers.js';
import { renderPapersHome } from '../src/ui/papers-home.js';
import {
  applyQuoteHighlights,
  findQuoteRange
} from '../src/ui/text-highlight.js';
import { NotesStore } from '../src/state/store.js';

test('findQuoteRange disambiguates repeats via prefix/suffix', () => {
  const plain = '视觉破栏是重点。中间隔着很多文字。最终视觉破栏定稿。';
  const hit = findQuoteRange(plain, [
    { exact: '视觉破栏', prefix: '最终', suffix: '定稿' }
  ]);
  const at = plain.lastIndexOf('视觉破栏');
  const span = { start: hit.start, end: hit.end };
  assert.deepEqual(span, { start: at, end: at + 4 });
});

test('single-pass tokenizer handles nested links, currency and escapes', () => {
  const nested = renderInlineMarkdown('[费用 $x^2$ 与 `code`](https://a.com)');
  assert.doesNotMatch(nested, /\u0000/);
  assert.match(nested, /href="https:\/\/a\.com"/);
  assert.match(nested, /inline-math/);
  assert.match(nested, /inline-code/);

  const moneyCases = [
    '单价$100、$200',
    '区间 $100-$200',
    '花费 \\$100 与 \\$200',
    '总价 $100'
  ];
  for (const prose of moneyCases) {
    const html = renderInlineMarkdown(prose);
    assert.doesNotMatch(html, /inline-math/, prose);
  }

  const escaped = renderInlineMarkdown('花费 \\$100');
  assert.match(escaped, /\$100/);
  assert.doesNotMatch(escaped, /\\\$100/);

  const math = renderInlineMarkdown('当 $x > 0$ 时，$f(x)=|x|$');
  assert.equal((math.match(/inline-math/g) || []).length, 2);

  assert.deepEqual(splitTableRow('| $f(x)=|x|$ | `a|b` | c\\|d |'), [
    '$f(x)=|x|$',
    '`a|b`',
    'c|d'
  ]);
});

test('inlinePlainText strips markdown and keeps leading digits', () => {
  assert.equal(
    inlinePlainText('2026 年**视觉破栏**与 $x^2$ [链接](https://a.com)'),
    '2026 年视觉破栏与 x^2 链接'
  );
  const excerpt = paperExcerpt({
    title: '排版研究',
    blocks: [
      { id: 'h1', kind: 'heading', text: '排版研究', props: { level: 1 } },
      { id: 'p1', kind: 'paragraph', text: '2026 年研究中英混排算法。' },
      { id: 'p2', kind: 'paragraph', text: 'x 轴表示每行字符数。' }
    ]
  });
  assert.match(excerpt, /^2026 年研究/);
  assert.match(excerpt, /x 轴表示/);

  const store = new NotesStore();
  store.createDoc('标签测试', '随笔');
  store.ui.view = 'home';
  const html = renderPapersHome(store);
  assert.doesNotMatch(html, /data-paper-tag="undefined"/);
});

test('script-aware measure stays within 28-44em for CJK/Latin prose', () => {
  const zh = [{ kind: 'paragraph', text: '中文排版算法研究。'.repeat(20) }];
  const en = [
    { kind: 'paragraph', text: 'Typography layout algorithm. '.repeat(30) }
  ];
  const mixed = [
    { kind: 'paragraph', text: '中英混排 Typography layout 算法。'.repeat(30) }
  ];
  const sparse = [{ kind: 'paragraph', text: 'Hello world with one 汉字' }];

  for (const blocks of [zh, en, mixed, sparse]) {
    const em = computeMeasureEm(blocks, { preset: 'paper', measure: 'paper' });
    assert.ok(em >= 28 && em <= 44, `measure=${em}`);
  }
  const wide = computeMeasureEm(zh, { preset: 'paper', measure: 'wide' });
  const narrow = computeMeasureEm(zh, { preset: 'paper', measure: 'narrow' });
  assert.ok(wide > narrow);
});

test('derived numbering plan counts figures, tables and equations', () => {
  const blocks = [
    { id: 'h1', kind: 'heading', props: { level: 1 }, text: '方法' },
    { id: 'p1', kind: 'paragraph', text: '正文' },
    {
      id: 'img1',
      kind: 'media',
      props: { kind: 'image' },
      caption: '系统架构'
    },
    { id: 'img2', kind: 'media', props: { kind: 'image' }, caption: '' },
    { id: 'm1', kind: 'math', text: 'E = mc^2' },
    { id: 'h2', kind: 'heading', props: { level: 1 }, text: '实验' },
    { id: 't1', kind: 'table', caption: '结果对比', text: '| a | b |\n| 1 | 2 |' },
    { id: 'img3', kind: 'diagram', caption: '流程图', content: 'graph TD' }
  ];
  const plan = computeNumberingPlan(blocks, { scheme: 'per-h1', locale: 'en' });
  assert.equal(plan.get('img1').fig, 'Fig. 1.1');
  assert.equal(plan.get('img2'), undefined);
  assert.equal(plan.get('m1').eq, '(1.1)');
  assert.equal(plan.get('t1').tbl, 'Table 2.1');
  assert.equal(plan.get('img3').fig, 'Fig. 2.1');

  const zhPlan = computeNumberingPlan(blocks, {
    scheme: 'global',
    locale: 'zh'
  });
  assert.equal(zhPlan.get('img1').fig, '图 1');
  assert.equal(zhPlan.get('img3').fig, '图 2');
});

test('numeric column detection rejects IDs, versions and dates', () => {
  const rows = [
    ['指标', '延迟', '版本', '编号', '日期'],
    ['A', '12.5', '1.2.3', '00123', '2026-01-01'],
    ['B', '108.25', '2.0.1', '00456', '2026-01-02'],
    ['C', '3.75', '10.1.0', '00789', '2026-01-03'],
    ['D', '1,024', '3.1.4', '00100', '2026-01-04']
  ];
  const aligns = detectNumericColumns(rows, []);
  assert.deepEqual(aligns, ['left', 'right', 'left', 'left', 'left']);
});

class FakeText {
  constructor(value, parent) {
    this.nodeValue = value;
    this.parentNode = parent;
    this.parentElement = parent;
  }

  splitText(offset) {
    const rest = new FakeText(this.nodeValue.slice(offset), this.parentNode);
    this.nodeValue = this.nodeValue.slice(0, offset);
    const idx = this.parentNode.childNodes.indexOf(this);
    this.parentNode.childNodes.splice(idx + 1, 0, rest);
    return rest;
  }
}

function makeFakeDom(parts) {
  const root = {
    childNodes: [],
    replaceChild(next, old) {
      const idx = this.childNodes.indexOf(old);
      this.childNodes.splice(idx, 1, next);
      next.parentNode = this;
      next.parentElement = this;
    },
    closest() {
      return null;
    }
  };
  for (const p of parts) {
    root.childNodes.push(new FakeText(p, root));
  }
  const doc = {
    createTreeWalker(_root, _what, filter) {
      const list = root.childNodes.filter((n) => n.nodeValue !== undefined);
      let i = -1;
      return {
        currentNode: null,
        nextNode() {
          i += 1;
          while (i < list.length && filter.acceptNode(list[i]) === 2) {
            i += 1;
          }
          this.currentNode = list[i] || null;
          return Boolean(this.currentNode);
        }
      };
    },
    createElement(tag) {
      return { tag, className: '', textContent: '', childNodes: [] };
    }
  };
  root.ownerDocument = doc;
  return root;
}

test('applyQuoteHighlights wraps matched text once without duplication', () => {
  const root = makeFakeDom(['秘密在于文字收紧', '、视觉破栏。']);
  applyQuoteHighlights(root, ['文字收紧、视觉破栏']);
  const serialized = root.childNodes
    .map((n) => n.nodeValue ?? `<mark>${n.textContent}</mark>`)
    .join('');
  assert.equal(serialized, '秘密在于<mark>文字收紧</mark><mark>、视觉破栏</mark>。');

  const multi = makeFakeDom(['第一段有甲词和乙词两处批注']);
  applyQuoteHighlights(multi, ['甲词', '乙词']);
  const multiHtml = multi.childNodes
    .map((n) => n.nodeValue ?? `<mark>${n.textContent}</mark>`)
    .join('');
  assert.equal(multiHtml, '第一段有<mark>甲词</mark>和<mark>乙词</mark>两处批注');
});

test('cleanCaptionText strips legacy hardcoded Fig/Table prefixes', () => {
  assert.equal(
    cleanCaptionText('Fig. 2 · 基于 Mermaid 的矢量渲染'),
    '基于 Mermaid 的矢量渲染'
  );
  assert.equal(cleanCaptionText('Fig. · 截图'), '截图');
  assert.equal(cleanCaptionText('图 1.2：系统架构'), '系统架构');
  assert.equal(cleanCaptionText('系统架构演进'), '系统架构演进');
});
