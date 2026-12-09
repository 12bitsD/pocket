import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseQuickInput,
  renderInlineMarkdown,
  searchNotes
} from '../src/domain/blocks.js';
import { detectTrigger, filterMentionItems } from '../src/domain/commands.js';
import { tokenizeInline } from '../src/domain/inline-tokens.js';
import { MathEngine, normalizeMathSource } from '../src/domain/math-engine.js';
import { splitTableRow } from '../src/domain/table-cells.js';
import { diffInlineText } from '../src/domain/text-diff.js';
import { filterPapers, formatPaperDate } from '../src/domain/papers.js';
import { computeNumberingPlan } from '../src/domain/typography.js';
import { applyFlushResult } from '../src/state/cloud-sync.js';
import { createPushHandler } from '../src/state/notes-live.js';
import { NotesStore } from '../src/state/store.js';
import { NotesSyncSocket } from '../src/state/sync-socket.js';
import { isCaretAtVisualEdge } from '../src/ui/block-caret.js';
import { cleanCaptionText, READ_RENDERERS } from '../src/ui/block-renderers.js';
import { applyCommandPick } from '../src/ui/command-actions.js';
import { collectBlockCommentsMeta } from '../src/ui/editor.js';
import { EditorTypingController } from '../src/ui/editor-controller.js';
import { commitEditedBlock } from '../src/ui/form-handlers.js';
import { computeImageBox } from '../src/ui/image-layout.js';
import { splitListBlock } from '../src/ui/list-editing.js';
import { findQuoteRange } from '../src/ui/text-highlight.js';

test('unclosed dollar runs no longer freeze the tokenizer', () => {
  const t0 = performance.now();
  const toks = tokenizeInline('$a $1 $b '.repeat(3000));
  const elapsed = performance.now() - t0;
  const msg = `took ${elapsed.toFixed(1)}ms`;
  assert.ok(elapsed < 2000, msg);
  assert.equal(toks.filter((t) => t.type === 'math').length, 0);
});

test('inline math accepts brackets, decimals and arithmetic', () => {
  const cases = ['$(a+b)$', '$[0,1]$', '$.5$', '$（x）$', '$2+2=4$'];
  for (const expr of cases) {
    const toks = tokenizeInline(expr);
    assert.equal(toks[0]?.type, 'math', expr);
  }
  assert.equal(tokenizeInline('总价 $100 与 $200')[0].type, 'text');

  const codeGuard = tokenizeInline('`$x$` 与 **a `**b`**');
  assert.equal(codeGuard[0].type, 'code');
  assert.equal(codeGuard.filter((t) => t.type === 'math').length, 0);

  const boldItalic = renderInlineMarkdown('***粗斜体***');
  assert.equal(boldItalic, '<strong><em>粗斜体</em></strong>');

  const md = '[f](https://en.wikipedia.org/wiki/A_(b))';
  const wiki = tokenizeInline(md);
  assert.equal(wiki[0].url, 'https://en.wikipedia.org/wiki/A_(b)');
  assert.equal(renderInlineMarkdown('\\== \\@'), '== @');
  assert.doesNotMatch(renderInlineMarkdown('\\==x=='), /<mark/);

  const tokens = tokenizeInline('前 $(未闭合');
  assert.equal(tokens[0].start, 0);
  assert.equal(tokens[0].end, 7);

  assert.deepEqual(splitTableRow('| a\\\\| b |'), ['a\\\\', 'b']);
  assert.deepEqual(splitTableRow('| b\\|'), ['b|']);
});

test('KaTeX sizes, deep nesting and CJK arguments stay safe', async () => {
  const engine = new MathEngine();
  await engine.warmup();
  const sized = ['\\rule{1em}{1em}', '\\hspace{2em}', 'x\\\\[6pt]y'];
  for (const src of sized) {
    const html = engine.render(src);
    assert.doesNotMatch(html, /NaN/);
    assert.doesNotMatch(html, /katex-error/);
  }
  assert.doesNotThrow(() => {
    engine.render('{'.repeat(3000) + 'x' + '}'.repeat(3000));
  });
  assert.equal(
    normalizeMathSource('\\text{甲{乙}丙}'),
    '\\text{甲{乙}丙}'
  );
  assert.equal(
    normalizeMathSource('\\href{https://a.com/中文}{标题}'),
    '\\href{https://a.com/中文}{\\text{标题}}'
  );
});

test('diff trims common edges and bounds LCS allocation', () => {
  const head = '共同前缀 token '.repeat(600);
  const tail = '共同后缀 token '.repeat(600);
  const before = `${head}旧词${tail}`;
  const after = `${head}新词${tail}`;
  const spans = diffInlineText(before, after);
  assert.deepEqual(spans, [
    { op: 'eq', text: head },
    { op: 'del', text: '旧' },
    { op: 'add', text: '新' },
    { op: 'eq', text: `词${tail}` }
  ]);
});

test('table rows, captions, list start and empty math numbering', () => {
  const table = READ_RENDERERS.table({
    id: 't1',
    text: '| A | B |\n| - | - |\n| - | - |\n| x | y |'
  });
  assert.equal((table.match(/<tr>/g) || []).length, 3);

  const rawCap = 'Table-driven design';
  assert.equal(cleanCaptionText(rawCap), rawCap);
  assert.equal(cleanCaptionText('Table 2 - Results'), 'Results');

  const list = READ_RENDERERS.list(
    { id: 'l1', text: '5. foo\n6. bar' },
    { locked: false }
  );
  assert.match(list, /<ol class="blk-list" start="5"/);

  const plan = computeNumberingPlan([
    { id: 'm0', kind: 'math', text: '   ' },
    { id: 'm1', kind: 'math', text: 'E=mc^2' }
  ]);
  assert.equal(plan.has('m0'), false);
  assert.equal(plan.get('m1').eq, '(1)');
});

test('mentions filter first and quick input preserves code indent', () => {
  const events = Array.from({ length: 8 }, (_, i) => ({
    event_id: `e${i}`,
    title: `会议${i}`,
    start_hhmm: '10:00'
  }));
  const hits = filterMentionItems('会议7', { events, notes: [] });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].eventId, 'e7');

  assert.equal(detectTrigger({ text: '/table', caret: 100 }).start, 0);
  assert.equal(detectTrigger({ text: '/table', caret: -1 }), null);

  const para = parseQuickInput('$$a$$ 与 $$b$$', 'doc');
  assert.equal(para.kind, 'paragraph');
  const fenced = '```python\n    def f():\n        return 1\n```';
  const code = parseQuickInput(fenced);
  assert.equal(code.text, '    def f():\n        return 1');

  const note = {
    note_id: 'n1',
    kind: 'doc',
    title: '架构',
    updated_at: '2026-12-09T00:00:00Z',
    blocks: [{ id: 'b1', kind: 'diagram', content: 'SecretNode --> B' }]
  };
  assert.equal(searchNotes([note], 'SecretNode').length, 1);
});

function localDayOf(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function makeField(value) {
  return {
    value,
    dataset: {},
    selectionStart: value.length,
    selectionEnd: value.length,
    scrollHeight: 32,
    style: {},
    setSelectionRange(s, e) {
      this.selectionStart = s;
      this.selectionEnd = e;
    }
  };
}

function makePopover() {
  return {
    sync() {},
    close() {},
    isOpen: () => false,
    handleKeydown: () => false
  };
}

test('paper dates use local timezone and search keeps relevance', () => {
  const d = new Date('2026-12-09T16:30:00Z');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const out = formatPaperDate(d.toISOString(), localDayOf(d));
  assert.equal(out, `今天 ${hh}:${mm}`);

  const docs = [
    {
      note_id: 'n1',
      kind: 'doc',
      title: '无关',
      updated_at: '2026-12-09T10:00:00Z',
      blocks: [{ id: 'b1', kind: 'paragraph', text: '排版算法' }]
    },
    {
      note_id: 'n2',
      kind: 'doc',
      title: '排版算法',
      updated_at: '2026-12-01T10:00:00Z',
      blocks: []
    }
  ];
  const hits = filterPapers(docs, { query: '排版算法' });
  assert.equal(hits[0].note_id, 'n2');
  const box = computeImageBox({ width: 1200, height: 800, dpr: 1 }, 1440);
  assert.equal(box.logicalWidth, 1200);
});

test('slash pick cancels pending debounce and cleans textarea value', () => {
  const store = new NotesStore();
  const doc = store.createDoc('命令', '随笔', [
    { id: 'p1', kind: 'paragraph', text: '/table' }
  ]);
  const typing = new EditorTypingController(store, makePopover());
  const field = makeField('/table');
  field.dataset = { editNote: doc.note_id, editBlock: 'p1' };
  typing.scheduleSave(field);

  const pick = applyCommandPick(store, { toggle() {} }, typing);
  pick({
    item: { id: 'table', label: '表格' },
    field,
    trig: { trigger: '/', start: 0, query: 'table' }
  });
  assert.equal(typing.saveTimer, null);
  assert.equal(field.value, '');
  assert.match(store.activeNote().blocks[0].text, /维度/);
  assert.doesNotMatch(store.activeNote().blocks[0].text, /\/table/);
  typing.flushPending();
});

test('quiet autosave commits on blur and revert clears pending edits', () => {
  const store = new NotesStore();
  const doc = store.createDoc('历史', '随笔', [
    { id: 'p1', kind: 'paragraph', text: '' }
  ]);
  const before = store.activeNote().commits.length;
  store.stageBlockText(doc.note_id, 'p1', '第一段正文');
  store.saveBlockQuiet(doc.note_id, 'p1', { text: '第一段正文' });
  commitEditedBlock(doc.note_id, 'p1', '第一段正文', store);
  assert.equal(store.activeNote().commits.length, before + 1);

  store.stageBlockText(doc.note_id, 'p1', '未保存的旧定时器文本');
  const firstId = store.activeNote().commits[0].commit_id;
  const reverted = store.revertToCommit(firstId);
  assert.equal(reverted, true);
  assert.equal(store.hasStagedBlock('p1'), false);
  assert.equal(store.activeNote().blocks[0].text, '');
});

test('exiting a single empty list item keeps caret in place', () => {
  const store = new NotesStore();
  const doc = store.createDoc('列表', '随笔', [
    { id: 'l1', kind: 'list', text: '- ' },
    { id: 'p2', kind: 'paragraph', text: '后文' }
  ]);
  const ta = makeField('- ');
  splitListBlock({ ta, blk: doc.blocks[0], noteId: doc.note_id, store });
  const blocks = store.activeNote().blocks;
  assert.equal(blocks[0].kind, 'paragraph');
  assert.equal(blocks[0].id, 'l1');
  assert.equal(blocks[1].id, 'p2');
  assert.equal(store.ui.caretTarget.blockId, 'l1');
});

test('mirror caret edge detects last visual line without extra row', () => {
  const prevDoc = globalThis.document;
  const prevCs = globalThis.getComputedStyle;
  const mirror = {
    isConnected: true,
    style: {},
    scrollHeight: 32,
    textContent: '',
    children: [],
    setAttribute() {},
    appendChild(c) {
      this.children.push(c);
    }
  };
  globalThis.document = {
    body: { appendChild() {} },
    createElement: () => mirror,
    createTextNode: (t) => ({ nodeValue: t })
  };
  globalThis.getComputedStyle = () => ({
    fontSize: '16px',
    lineHeight: '16px',
    paddingTop: '8px',
    paddingBottom: '8px'
  });
  try {
    const ta = {
      isConnected: true,
      value: '单行文本',
      selectionStart: 4,
      ownerDocument: globalThis.document
    };
    mirror.children = [{ offsetTop: 8 }];
    const origCreate = globalThis.document.createElement;
    globalThis.document.createElement = (tag) => {
      return tag === 'span' ? { offsetTop: 8 } : mirror;
    };
    assert.equal(isCaretAtVisualEdge(ta, false), true);
    mirror.scrollHeight = 48;
    ta.value = '第一行\n第二行';
    ta.selectionStart = 1;
    assert.equal(isCaretAtVisualEdge(ta, false), false);
    globalThis.document.createElement = origCreate;
  } finally {
    globalThis.document = prevDoc;
    globalThis.getComputedStyle = prevCs;
  }
});

test('flush remaps IDs, clones payloads and applies meta push', () => {
  const store = new NotesStore();
  store.cloud.baseUrl = 'https://cloud.example.com';
  const doc = store.createDoc('云端新建', '研究');
  const localId = doc.note_id;
  assert.equal(doc._localOnly, true);

  store.insertBlockAfter(localId, doc.blocks[0].id, {
    id: 'b2',
    kind: 'paragraph',
    text: '初始'
  });
  const queued = store.state.offlineQueue.at(-1);
  assert.notEqual(queued.params.blocks, doc.blocks);
  store.stageBlockText(localId, 'b2', '后续修改');
  assert.equal(queued.params.blocks[1].text, '初始');

  applyFlushResult(store, {
    doneIds: new Set(),
    maps: { notes: new Map([[localId, 'srv_note_1']]), comments: new Map() },
    acked: []
  });
  const remapped = store.noteById('srv_note_1');
  assert.ok(remapped);
  assert.equal(remapped._localOnly, undefined);
  assert.equal(store.state.activeNoteId, 'srv_note_1');

  remapped._serverHead = 'head_a';
  remapped._serverRevision = 2;
  const onPush = createPushHandler(store, () => {});
  onPush({
    entity_type: 'note',
    entity_id: 'srv_note_1',
    action: 'update',
    revision: 3,
    payload: { title: '远端新标题', head_commit_id: 'head_a' }
  });
  assert.equal(remapped.title, '远端新标题');
});

test('offline socket close marks suspended so online resume reconnects', () => {
  const prevNav = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true
  });
  try {
    const sock = new NotesSyncSocket(
      { baseUrl: 'https://cloud.example.com', namespace: 'default' },
      () => {}
    );
    sock.connect();
    assert.equal(sock.suspended, true);
    sock.dispose();
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      value: prevNav,
      configurable: true
    });
  }
});

test('comment highlight quotes keep prefix and suffix context', () => {
  const meta = collectBlockCommentsMeta('n1', [
    {
      note_id: 'n1',
      block_id: 'b1',
      status: 'open',
      quote_exact: '重点',
      quote_prefix: '最终',
      quote_suffix: '定稿'
    }
  ]);
  const hit = findQuoteRange('重点在前。最终重点定稿。', meta.quotes.get('b1'));
  assert.equal(hit.start, 7);
});
