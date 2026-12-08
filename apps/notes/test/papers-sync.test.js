import test from 'node:test';
import assert from 'node:assert/strict';

import { PocketNotesCloudClient } from '../src/state/cloud-client.js';
import { CloudSyncCoordinator } from '../src/state/cloud-sync.js';
import { persistWorkspaceState } from '../src/state/persistence.js';
import { NotesStore } from '../src/state/store.js';
import { NotesSyncSocket } from '../src/state/sync-socket.js';

function mockFetch(handler) {
  const calls = [];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body || '{}');
    calls.push({ url, method: url.split('/').pop(), body });
    const data = await handler(url.split('/').pop(), body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ data })
    };
  };
  return { calls, restore: () => { globalThis.fetch = prev; } };
}

function workspaceFixture() {
  return {
    notes: [
      { note_id: 'doc_a', kind: 'doc', title: 'A', head_commit_id: 'cmt_a1',
        revision: 1, block_count: 1, excerpt: '第一段摘要' },
      { note_id: 'doc_b', kind: 'doc', title: 'B', head_commit_id: 'cmt_b1',
        revision: 3, block_count: 2, excerpt: 'B 摘要' }
    ],
    active_note: {
      note: { note_id: 'doc_a', kind: 'doc', title: 'A', revision: 1 },
      blocks: [{ id: 'b1', kind: 'paragraph', text: '第一段摘要' }]
    },
    events: [],
    comments: [],
    proposals: []
  };
}

test('pullWorkspace fetches the whole library in exactly one RPC', async () => {
  const mock = mockFetch(() => workspaceFixture());
  try {
    const client = new PocketNotesCloudClient({ baseUrl: 'https://x.test' });
    const ws = await client.pullWorkspace('doc_a');
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'note.workspace');
    const a = ws.notes.find((n) => n.note_id === 'doc_a');
    const b = ws.notes.find((n) => n.note_id === 'doc_b');
    assert.equal(a.blocks.length, 1);
    assert.equal(a._stub, undefined);
    assert.equal(b._stub, true);
    assert.equal(b.excerpt, 'B 摘要');
  } finally {
    mock.restore();
  }
});

test('Local writes flush patches without pulling workspace back', async () => {
  const store = new NotesStore();
  store.cloud.baseUrl = 'https://x.test';
  const mock = mockFetch((method, body) => ({
    note: { note_id: body.params.ref, revision: 7, head_commit_id: 'cmt_srv' },
    commit_id: 'cmt_srv'
  }));
  try {
    const doc = store.createDoc('云端写作', '随笔');
    store.state.offlineQueue = [];
    const bid = doc.blocks[0].id;
    for (let i = 0; i < 15; i += 1) {
      store.saveBlockQuiet(doc.note_id, bid, { text: `第 ${i} 次停顿` });
    }
    assert.equal(store.state.offlineQueue.length, 1);

    const coord = new CloudSyncCoordinator(store);
    coord.scheduleFlush();
    await new Promise((r) => setTimeout(r, 420));

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'note.patch');
    assert.equal(store.state.offlineQueue.length, 0);
    assert.equal(store.noteById(doc.note_id)._serverRevision, 7);
  } finally {
    mock.restore();
  }
});

test('WS echo pushes are ignored; remote pushes fetch one note', async () => {
  const store = new NotesStore();
  store.cloud.baseUrl = 'https://x.test';
  const ws = workspaceFixture();
  store.state.notes = [
    { ...ws.notes[0], blocks: [], _remote: true, _serverRevision: 5,
      _serverHead: 'cmt_a5', head_commit_id: 'cmt_a5' }
  ];
  const mock = mockFetch(() => ({
    note: ws.notes[0],
    blocks: [{ id: 'b1', kind: 'paragraph', text: '远端更新' }]
  }));
  let pushed = null;
  const prevWs = globalThis.WebSocket;
  globalThis.WebSocket = class {
    addEventListener() {}
    close() {}
  };
  try {
    const coord = new CloudSyncCoordinator(store);
    coord.reconnect();
    pushed = coord.socket.onPush;
    coord.socket.dispose();

    pushed({ entity_type: 'note', entity_id: 'doc_a', action: 'upsert',
      revision: 5, payload: { head_commit_id: 'cmt_a5' } });
    assert.equal(mock.calls.length, 0);

    pushed({ entity_type: 'note', entity_id: 'doc_a', action: 'upsert',
      revision: 6, payload: { head_commit_id: 'cmt_a6', title: '远端标题' } });
    assert.equal(store.noteById('doc_a').title, '远端标题');
    await new Promise((r) => setTimeout(r, 280));
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'note.get');
    assert.equal(store.noteById('doc_a').blocks[0].text, '远端更新');
  } finally {
    globalThis.WebSocket = prevWs;
    mock.restore();
  }
});

test('Persistence keeps only recent snapshots and WS suspends cleanly', () => {
  const store = new NotesStore();
  const doc = store.createDoc('长文', '随笔');
  for (let i = 0; i < 20; i += 1) {
    store.updateBlockByNote(
      doc.note_id, doc.blocks[0].id, { text: `版本 ${i}` }, `编辑 ${i}`
    );
  }
  const writes = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    setItem: (k, v) => writes.set(k, v),
    getItem: (k) => writes.get(k) || null
  };
  try {
    persistWorkspaceState(store.state);
    const saved = JSON.parse(writes.get('pocket.notes.state.v1'));
    const savedDoc = saved.notes.find((n) => n.note_id === doc.note_id);
    const withBlocks = savedDoc.commits.filter((c) => Array.isArray(c.blocks));
    assert.ok(withBlocks.length <= 3);
    assert.equal(store.noteById(doc.note_id).commits.length, 21);

    const sock = new NotesSyncSocket({}, () => {});
    let closed = false;
    sock.ws = { close: () => { closed = true; } };
    sock.suspend();
    assert.equal(closed, true);
    assert.equal(sock.ws, null);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});
