import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildCommandBlock,
  detectTrigger,
  filterMentionItems,
  filterSlashCommands,
  matchMarkdownShortcut
} from '../src/domain/commands.js';
import {
  classifyEvent,
  resolveEventWindow,
  selectEventsForBlock
} from '../src/domain/events-view.js';
import {
  collectPaperFacets,
  filterPapers,
  parseTagList
} from '../src/domain/papers.js';
import { NotesStore } from '../src/state/store.js';
import { splitListBlock } from '../src/ui/list-editing.js';
import { reconcileBlockRows } from '../src/ui/reconcile-blocks.js';

const TODAY = '2026-12-09';

const SAMPLE_EVENTS = Object.freeze([
  {
    event_id: 'ev_1',
    title: 'Pocket Papers 架构评审',
    instance_date: TODAY,
    start_hhmm: '10:30',
    end_hhmm: '11:30'
  },
  {
    event_id: 'ev_2',
    title: '本周研究复盘',
    instance_date: '2026-12-10',
    all_day: true
  }
]);

test('Slash commands, @ mentions, and Markdown shortcuts resolve', () => {
  const evCmd = filterSlashCommands('日程');
  assert.equal(evCmd.length, 1);
  assert.equal(evCmd[0].id, 'events');
  assert.ok(filterSlashCommands('gongshi').some((c) => c.id === 'math'));

  assert.deepEqual(detectTrigger({ text: '你好 /日程', caret: 6 }), {
    trigger: '/',
    start: 3,
    query: '日程'
  });
  assert.equal(detectTrigger({ text: 'a@b.com', caret: 3 }), null);
  assert.equal(detectTrigger({ text: '@work', caret: 5 }).trigger, '@');

  const h2 = matchMarkdownShortcut('## 研究方法');
  assert.equal(h2.kind, 'heading');
  assert.equal(h2.props.level, 2);
  assert.equal(matchMarkdownShortcut('普通正文'), null);

  const built = buildCommandBlock('events');
  assert.equal(built.block.kind, 'events');
  assert.equal(built.needsFollowUp, true);

  const mentions = filterMentionItems('评审', { events: SAMPLE_EVENTS });
  assert.equal(mentions.length, 1);
  assert.equal(mentions[0].eventId, 'ev_1');
});

test('Papers facets, tag parsing, and collection filters collect docs', () => {
  const notes = [
    {
      note_id: 'd1',
      kind: 'doc',
      title: 'Agent 协议',
      collection: '会议纪要',
      tags: ['ai', 'meeting'],
      blocks: [{ id: 'b1', kind: 'paragraph', text: '日程联动评审' }]
    },
    {
      note_id: 'd2',
      kind: 'doc',
      title: '长上下文精读',
      collection: '文献精读',
      tags: ['ai', 'reading'],
      blocks: []
    },
    { note_id: 'r1', kind: 'record', title: '日常', tags: ['daily'] }
  ];
  const facets = collectPaperFacets(notes);
  assert.equal(facets.total, 2);
  assert.deepEqual(facets.tags[0], { name: 'ai', count: 2 });

  const byTag = filterPapers(notes, { tag: 'meeting' });
  assert.equal(byTag.length, 1);
  assert.equal(byTag[0].note_id, 'd1');
  const byCol = filterPapers(notes, { collection: '文献精读' });
  assert.equal(byCol[0].note_id, 'd2');
  assert.deepEqual(parseTagList('#ai, agent，#ai'), ['ai', 'agent']);
});

test('Calendar events resolve ranges, status, and single-event blocks', () => {
  const week = resolveEventWindow({ range: 'week' }, TODAY);
  assert.equal(week.start, TODAY);
  assert.equal(week.end, '2026-12-15');
  const tmr = resolveEventWindow({ range: 'tomorrow' }, TODAY);
  assert.equal(tmr.start, '2026-12-10');

  const weekProps = { range: 'week' };
  const weekItems = selectEventsForBlock(SAMPLE_EVENTS, weekProps, TODAY);
  assert.equal(weekItems.length, 2);
  const singleProps = { event_id: 'ev_2' };
  const single = selectEventsForBlock(SAMPLE_EVENTS, singleProps, TODAY);
  assert.equal(single.length, 1);
  assert.equal(single[0].title, '本周研究复盘');

  const now = new Date(`${TODAY}T10:45:00`);
  assert.equal(classifyEvent(SAMPLE_EVENTS[0], now, TODAY), 'ongoing');
  assert.equal(classifyEvent(SAMPLE_EVENTS[1], now, TODAY), 'upcoming');
});

test('Store createDoc focuses an empty paragraph and stages quietly', () => {
  const store = new NotesStore();
  const doc = store.createDoc('新 Paper', '随笔');
  assert.equal(store.ui.view, 'editor');
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0].kind, 'paragraph');
  assert.equal(store.ui.editingBlockId, doc.blocks[0].id);

  let uiRenders = 0;
  store.subscribe(() => {
    uiRenders += 1;
  });
  store.stageBlockText(doc.note_id, doc.blocks[0].id, '第一段');
  store.saveBlockQuiet(doc.note_id, doc.blocks[0].id, '第一段');
  assert.equal(uiRenders, 0);
  assert.equal(store.activeNote().blocks[0].text, '第一段');

  uiRenders = 0;
  store.updateBlockByNote(
    doc.note_id, doc.blocks[0].id, { kind: 'list', text: '- [ ] 第一项' }
  );
  const ta = {
    value: '- [ ] 第一项',
    selectionStart: 9,
    style: {},
    scrollHeight: 30,
    setSelectionRange() {}
  };
  const listBlk = store.activeNote().blocks[0];
  splitListBlock({ ta, blk: listBlk, noteId: doc.note_id, store });
  assert.equal(ta.value, '- [ ] 第一项\n- [ ] ');

  ta.selectionStart = ta.value.length;
  splitListBlock({ ta, blk: listBlk, noteId: doc.note_id, store });
  const kinds = store.activeNote().blocks.map((b) => `${b.kind}:${b.text}`);
  assert.deepEqual(kinds, ['list:- [ ] 第一项', 'paragraph:']);
});

class FakeRow {
  constructor(id, html) {
    this.dataset = { blockWrap: id };
    this.html = html;
    this.parent = null;
    this.nextElementSibling = null;
  }

  querySelector() {
    return null;
  }

  contains() {
    return false;
  }

  replaceWith(next) {
    const idx = this.parent ? this.parent.children.indexOf(this) : -1;
    if (idx >= 0) {
      this.parent.children.splice(idx, 1, next);
      next.parent = this.parent;
    }
  }

  remove() {
    const idx = this.parent ? this.parent.children.indexOf(this) : -1;
    if (idx >= 0) {
      this.parent.children.splice(idx, 1);
    }
  }
}

function makeContainer() {
  return {
    children: [],
    firstElementChild: null,
    insertBefore(row, ref) {
      if (ref && !this.children.includes(ref)) {
        throw new Error('NotFoundError: reference node is not a child');
      }
      const old = this.children.indexOf(row);
      if (old >= 0) {
        this.children.splice(old, 1);
      }
      const at = ref ? this.children.indexOf(ref) : this.children.length;
      this.children.splice(at, 0, row);
      row.parent = this;
      this.firstElementChild = this.children[0] || null;
    }
  };
}

test('deploy workflow live probe matches the Notes HTML title', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const wfPath = '../../../.github/workflows/deploy.yml';
  const wf = readFileSync(new URL(wfPath, import.meta.url), 'utf8');
  const title = /<title>[^<]+<\/title>/.exec(html)?.[0];
  assert.ok(title);
  assert.ok(wf.includes(`/notes/" | grep -q "${title}"`));
});

test('reconcileBlockRows tracks props changes and reorders safely', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        set innerHTML(html) {
          const id = /data-block-wrap="([^"]+)"/.exec(html)[1];
          this.content = { firstElementChild: new FakeRow(id, html) };
        }
      };
    }
  };
  try {
    const box = makeContainer();
    const render = (b) => {
      const range = b.props?.range || '';
      return `<div data-block-wrap="${b.id}">${range}:${b.text}</div>`;
    };
    const blocks = [
      { id: 'a', kind: 'paragraph', text: '一' },
      { id: 'b', kind: 'events', text: '', props: { range: 'today' } }
    ];
    reconcileBlockRows(box, blocks, render, null);
    blocks[1] = { ...blocks[1], props: { range: 'week' } };
    blocks.reverse();
    reconcileBlockRows(box, blocks, render, null);
    assert.deepEqual(
      box.children.map((el) => el.html),
      [
        '<div data-block-wrap="b">week:</div>',
        '<div data-block-wrap="a">:一</div>'
      ]
    );
  } finally {
    globalThis.document = prevDoc;
  }
});
