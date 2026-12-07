import test from 'node:test';
import assert from 'node:assert/strict';

import {
  THEME_LIST,
  diffBlockLists,
  exportNoteMarkdown,
  parseQuickInput,
  renderInlineMarkdown,
  searchNotes
} from '../src/domain/blocks.js';
import {
  compileBoardDsl,
  renderLatexHtml,
  renderMermaidSvg
} from '../src/domain/math-diagram.js';
import { buildWsUrl } from '../src/state/cloud-client.js';
import { NotesStore } from '../src/state/store.js';
import { buildSandboxedSrcdoc } from '../src/ui/canvas-html.js';
import {
  addWhiteboardNode,
  moveWhiteboardNode,
  renameWhiteboardNode
} from '../src/ui/whiteboard.js';

test('Typora inline markdown & quick input parser handle prose', () => {
  const html = renderInlineMarkdown('**bold** `$x^2$` ==hi== @work-agent #ai');
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /mention-chip/);
  assert.match(html, /ink-mark/);

  const heading = parseQuickInput('## Section Two');
  assert.equal(heading.kind, 'heading');
  assert.equal(heading.props.level, 2);

  const math = parseQuickInput('$$E = mc^2$$');
  assert.equal(math.kind, 'math');
  assert.equal(math.text, 'E = mc^2');

  const stamp = parseQuickInput('Quick thought');
  assert.equal(stamp.kind, 'entry_stamp');
  assert.equal(stamp.props.author, 'me');
});

test('Academic math, Mermaid SVG, and Whiteboard DSL render cleanly', () => {
  const eq = renderLatexHtml('\\sum_{i=1}^{n} \\frac{x_i}{n}');
  assert.match(eq, /∑/);
  assert.match(eq, /math-frac/);

  const svg = renderMermaidSvg('graph LR\nA[Record] -->|sync| B[Docs]');
  assert.match(svg, /<svg/);
  assert.match(svg, /Record/);
  assert.match(svg, /Docs/);

  const scene = compileBoardDsl({
    title: 'Flow',
    nodes: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B', tone: 'accent' }
    ],
    edges: [{ from: 'a', to: 'b', label: 'go' }]
  });
  assert.equal(scene.elements.length, 3);
  const nextJson = addWhiteboardNode(JSON.stringify(scene), 'diamond');
  const parsed = JSON.parse(nextJson);
  assert.equal(parsed.elements.length, 4);
  const movedJson = moveWhiteboardNode(nextJson, 'a', 40, 20);
  const movedA = JSON.parse(movedJson).elements.find((e) => e.id === 'a');
  assert.equal(movedA.x, 76);
  const renamed = renameWhiteboardNode(movedJson, 'a', 'Gateway');
  assert.equal(
    JSON.parse(renamed).elements.find((e) => e.id === 'a').label,
    'Gateway'
  );
  assert.equal(
    buildWsUrl('https://pocket.example.com/', 'work'),
    'wss://pocket.example.com/v1/link?namespace=work'
  );
});

test('Sandboxed HTML canvas injects theme vars and height bridge', () => {
  const srcdoc = buildSandboxedSrcdoc('blk_c1', '<div>Hello</div>');
  assert.match(srcdoc, /--paper:/);
  assert.match(srcdoc, /pocket-canvas-height/);
  assert.equal(THEME_LIST.length, 5);
});

test('Store supports Git commits, revert, comments, and proposal merge', () => {
  const store = new NotesStore();
  const initialCommits = store.activeNote().commits.length;
  store.appendQuickRecord('Logged an offline idea #focus');
  assert.equal(store.activeNote().commits.length, initialCommits + 1);

  const firstCommitId = store.activeNote().commits[0].commit_id;
  const beforeCount = store.activeNote().blocks.length;
  store.revertToCommit(firstCommitId);
  assert.notEqual(store.activeNote().blocks.length, beforeCount);

  store.openNote('doc_paper_01');
  const docBefore = store.activeNote().blocks.length;
  store.resolveComment('cmt_demo1', { mergeProposalId: 'prp_demo1' });
  assert.equal(store.activeNote().blocks.length, docBefore + 1);

  const md = exportNoteMarkdown(store.activeNote());
  assert.match(md, /<!-- blk:blk_p1 -->/);
  assert.equal(searchNotes(store.state.notes, 'Pocket Notes').length, 1);

  const diffs = diffBlockLists(
    [{ id: 'a', kind: 'paragraph', text: 'v1' }],
    [
      { id: 'a', kind: 'paragraph', text: 'v2' },
      { id: 'b', kind: 'paragraph', text: 'new' }
    ]
  );
  assert.equal(diffs.length, 2);

  store.openNote('rec_today');
  const added = store.appendQuickRecord('Standalone insight');
  const extracted = store.extractBlockToDoc(added.id);
  assert.ok(extracted);
  assert.equal(store.activeNote().note_id, extracted.note_id);
});
