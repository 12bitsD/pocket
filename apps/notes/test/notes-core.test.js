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
import {
  applyIncomingNotesRelease,
  isNewerNotesRelease,
  renderUpdateBanner
} from '../src/state/app-update.js';
import { buildWsUrl } from '../src/state/cloud-client.js';
import { NotesSyncSocket } from '../src/state/sync-socket.js';
import { groupFlatComments } from '../src/state/collab-ops.js';
import { NotesStore } from '../src/state/store.js';
import {
  buildSandboxedSrcdoc,
  buildStandaloneCanvasHtml
} from '../src/ui/canvas-html.js';
import { renderModal, resolveCloudBaseUrl } from '../src/ui/modals.js';
import {
  addWhiteboardNode,
  connectWhiteboardNodes,
  deleteWhiteboardNode,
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
  store.setSpace('record');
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
  assert.equal(searchNotes(store.state.notes, 'Pocket Papers').length, 1);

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

test('Hardened XSS, chained Mermaid, LaTeX boundaries, and cloud queue', () => {
  const xssSvg = renderMermaidSvg('<svg onload="alert(1)"></svg>');
  assert.doesNotMatch(xssSvg, /<svg\s+onload/);
  assert.match(xssSvg, /&lt;svg/);

  const chained = renderMermaidSvg(
    'graph LR\nInput[输入] --> Process[处理] --> Output[交付]'
  );
  assert.match(chained, /输入/);
  assert.match(chained, /处理/);
  assert.match(chained, /交付/);

  const latex = renderLatexHtml('\\left(a \\geq b\\right) \\inf \\top');
  assert.match(latex, /\\left/);
  assert.match(latex, /\\inf/);
  assert.match(latex, /\\top/);

  const md = renderInlineMarkdown(
    'See `$a^2$`, $x < y$, and [link](https://example.com/a*b==c)'
  );
  assert.match(md, /<code class="inline-code">\$a\^2\$<\/code>/);
  assert.match(md, /<span class="inline-math">x &lt; y<\/span>/);
  assert.doesNotMatch(md, /&amp;lt;/);
  assert.match(md, /href="https:\/\/example\.com\/a\*b==c"/);

  const grouped = groupFlatComments([
    { comment_id: 'c1', body: 'root', parent_comment_id: null },
    {
      comment_id: 'c2',
      body: 'reply',
      parent_comment_id: 'c1',
      proposal_id: 'p1'
    }
  ]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].replies.length, 1);
  assert.equal(grouped[0].proposal_id, 'p1');

  const docBlk = parseQuickInput('Plain doc paragraph', 'doc');
  assert.equal(docBlk.kind, 'paragraph');

  const store = new NotesStore();
  store.updateCloud({ baseUrl: 'https://pocket.example.com' });
  store.appendQuickRecord('Queued offline');
  assert.equal(store.state.offlineQueue.length, 1);
  store.activeNote().commits.push({
    commit_id: 'cmt_remote_stub',
    message: 'remote summary only'
  });
  assert.equal(store.revertToCommit('cmt_remote_stub'), false);

  store.state.offlineQueue = [];
  store.openNote('doc_paper_01');
  store.resolveComment('cmt_demo1', { mergeProposalId: 'prp_demo1' });
  assert.equal(store.state.offlineQueue.length, 1);
  assert.equal(store.state.offlineQueue[0].method, 'comment.resolve');
});

test('Audit-1000 rendering: nested LaTeX, currency, Mermaid, CSP', () => {
  const nested = renderLatexHtml('\\frac{\\sqrt{\\pi}}{2} + e^{-x^{2n}}');
  assert.match(nested, /math-frac/);
  assert.match(nested, /math-sqrt/);
  assert.match(nested, /<sup>-x<sup>2n<\/sup><\/sup>/);

  const prose = renderInlineMarkdown(
    'Price $100 to $200, ~~old~~, 中文@work-agent和#标签\u0000S0\u0000'
  );
  assert.doesNotMatch(prose, /inline-math/);
  assert.match(prose, /<del>old<\/del>/);
  assert.match(prose, /mention-chip">@work-agent/);
  assert.match(prose, /tag-inline">#标签/);

  const diag = renderMermaidSvg(
    '%% comment\nflowchart TD\nA((Start)) --> B{Check}; B -.-> C([Done])'
  );
  assert.match(diag, /<polygon/);
  assert.match(diag, /Start/);
  assert.match(diag, /Done/);

  const srcdoc = buildSandboxedSrcdoc('blk_x', '<div>Hi</div>');
  assert.match(srcdoc, /Content-Security-Policy/);
  assert.match(srcdoc, /default-src 'none'/);
  const standalone = buildStandaloneCanvasHtml('<p>A</p>');
  assert.match(standalone, /--paper:/);
});

test('Audit-1000 collab: whiteboard, comments, undo, export, search', () => {
  const board = compileBoardDsl({
    nodes: [{ id: 'n1', label: 'A' }, { id: 'n2', label: 'B' }],
    edges: []
  });
  const linked = connectWhiteboardNodes(
    JSON.stringify(board), 'n1', 'n2', 'ok'
  );
  assert.equal(JSON.parse(linked).elements.length, 3);
  const pruned = deleteWhiteboardNode(linked, 'n1');
  assert.equal(JSON.parse(pruned).elements.length, 1);

  const nestedCmts = groupFlatComments([
    { comment_id: 'r1', body: 'root', parent_comment_id: null },
    { comment_id: 'r2', body: 'lvl1', parent_comment_id: 'r1' },
    { comment_id: 'r3', body: 'lvl2', parent_comment_id: 'r2' }
  ]);
  assert.equal(nestedCmts.length, 1);
  assert.equal(nestedCmts[0].replies.length, 2);

  const store = new NotesStore();
  const note = store.activeNote();
  const countBefore = note.blocks.length;
  store.deleteBlock(note.blocks[0].id);
  assert.equal(store.activeNote().blocks.length, countBefore - 1);
  assert.equal(store.undoLast(), true);
  assert.equal(store.activeNote().blocks.length, countBefore);

  store.renameNoteTitle(note.note_id, 'Renamed Exact');
  assert.equal(store.noteById(note.note_id).title, 'Renamed Exact');
  store.appendBlock({
    kind: 'media',
    caption: 'Diagram Shot',
    props: { kind: 'image', src: 'https://example.com/a.png' }
  });
  const md = exportNoteMarkdown(store.activeNote());
  assert.match(md, /^---\ntitle: "Renamed Exact"/);
  assert.match(md, /!\[Diagram Shot\]\(https:\/\/example\.com\/a\.png\)/);
  assert.equal(searchNotes(store.state.notes, 'Renamed Exact').length, 1);

  store.openModal('search');
  assert.equal(store.ui.modal, 'search');
  store.openDrawer('history');
  assert.equal(store.ui.modal, null);
  assert.equal(store.ui.drawer, 'history');
  store.closeOverlays();
  assert.equal(store.ui.drawer, null);
});

test('Notes native OTA bridge handles versions and WS frames', async () => {
  assert.equal(
    isNewerNotesRelease({ versionCode: 10099 }, { version_code: 10199 }),
    true
  );
  assert.equal(
    isNewerNotesRelease({ versionCode: 10199 }, { version_code: 10199 }),
    false
  );
  const store = new NotesStore();
  const prevCap = globalThis.Capacitor;
  const info = { versionName: '0.1.0', versionCode: 10099 };
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: { PocketNotes: { getAppInfo: async () => info } }
  };
  try {
    const incoming = {
      app: 'notes',
      version_name: '0.1.1',
      version_code: 10199,
      sha256: 'abc123',
      notes: '优化白板',
      download_path: '/v1/app/download/0.1.1?app=notes'
    };
    const next = await applyIncomingNotesRelease(store, incoming);
    assert.equal(next?.version_name, '0.1.1');
    assert.match(renderUpdateBanner(store), /v0\.1\.1/);
    const seen = [];
    const sock = new NotesSyncSocket({}, () => {}, 0, (r) => seen.push(r));
    const pushFrame = { type: 'NOTES_APP_UPDATE', release: incoming };
    const ackFrame = {
      type: 'HELLO_ACK',
      latest_seq: 3,
      latest_apps: { notes: incoming }
    };
    sock.handleMessage({ data: JSON.stringify(pushFrame) });
    sock.handleMessage({ data: JSON.stringify(ackFrame) });
    assert.equal(seen.length, 2);
  } finally {
    globalThis.Capacitor = prevCap;
  }
});

test('Cloud modal prefills same-origin URL outside native shell', () => {
  const httpsLoc = { protocol: 'https:', origin: 'https://pocket.example.com' };
  const httpLoc = { protocol: 'http:', origin: 'http://127.0.0.1:8787' };
  assert.equal(
    resolveCloudBaseUrl('', httpsLoc),
    'https://pocket.example.com'
  );
  assert.equal(resolveCloudBaseUrl('', httpLoc), 'http://127.0.0.1:8787');
  assert.equal(
    resolveCloudBaseUrl('https://saved.example.com', httpsLoc),
    'https://saved.example.com'
  );
  const fileLoc = { protocol: 'file:', origin: 'null' };
  assert.equal(resolveCloudBaseUrl('', fileLoc), '');
  assert.equal(resolveCloudBaseUrl('', null), '');

  const store = new NotesStore();
  store.ui.modal = 'cloud';
  store.cloud.baseUrl = '';
  const prevLoc = globalThis.location;
  globalThis.location = httpsLoc;
  try {
    assert.match(renderModal(store), /value="https:\/\/pocket\.example\.com"/);
  } finally {
    if (prevLoc === undefined) {
      delete globalThis.location;
    } else {
      globalThis.location = prevLoc;
    }
  }
});
