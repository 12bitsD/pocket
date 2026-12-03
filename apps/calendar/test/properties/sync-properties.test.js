import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import {
  EMPTY_OFFLINE_QUEUE,
  recordOfflineTodoDelete,
  recordOfflineTodoSave
} from '../../src/state/offline-queue.js';
import { reapplyOfflineOverlay } from '../../src/state/offline-flush.js';
import {
  applySyncBatch,
  applySyncFrame,
  deleteByRevision,
  upsertByRevision
} from '../../src/state/sync-reducer.js';

const BASE_DATA = Object.freeze({
  lastSeq: 0,
  masterEvents: [],
  todos: []
});

const frameArb = fc.record({
  seq: fc.integer({ min: 1, max: 500 }),
  entity_type: fc.constantFrom('todo'),
  action: fc.constantFrom('upsert', 'delete'),
  entity_id: fc.stringMatching(/^td_[a-z]{1,3}$/),
  revision: fc.integer({ min: 1, max: 20 }),
  payload: fc.record({
    todo_id: fc.stringMatching(/^td_[a-z]{1,3}$/),
    text: fc.string({ maxLength: 15 }),
    assignee: fc.constantFrom('none', '@me'),
    done: fc.boolean(),
    enabled: fc.boolean(),
    locked: fc.boolean(),
    revision: fc.integer({ min: 1, max: 20 })
  })
});

function syncFrameFrom(spec) {
  return {
    ...spec,
    action: spec.action === 'delete' ? 'delete' : 'upsert',
    payload: {
      ...spec.payload,
      todo_id: spec.entity_id,
      revision: spec.revision
    }
  };
}

test('property: sync seq monotonic and duplicate frames idempotent', () => {
  fc.assert(fc.property(frameArb, (spec) => {
    const frame = syncFrameFrom(spec);
    const once = applySyncFrame(BASE_DATA, frame);
    const twice = applySyncFrame(once, frame);
    assert.ok(once.lastSeq >= frame.seq);
    assert.deepEqual(twice, once);
    const lower = applySyncFrame(once, { ...frame, seq: 1, revision: 1 });
    assert.ok(lower.lastSeq >= once.lastSeq);
  }), { numRuns: 300 });
});

test('property: stale revisions never overwrite newer entity state', () => {
  const itemArb = fc.record({
    todo_id: fc.constant('td_x'),
    text: fc.string({ maxLength: 10 }),
    revision: fc.integer({ min: 1, max: 100 })
  });
  fc.assert(fc.property(
    itemArb,
    fc.integer({ min: 1, max: 50 }),
    fc.string({ maxLength: 10 }),
    (older, delta, nextText) => {
      const newer = {
        ...older,
        text: nextText,
        revision: older.revision + delta
      };
      const afterNew = upsertByRevision([], 'todo_id', newer);
      const afterStale = upsertByRevision(afterNew, 'todo_id', older);
      assert.deepEqual(afterStale[0], newer);
      const kept = deleteByRevision(
        afterNew, 'todo_id', 'td_x', older.revision
      );
      assert.equal(kept.length, 1);
    }
  ), { numRuns: 300 });
});

function makeOfflineCtx(initialTodos) {
  return {
    timezone: 'Asia/Shanghai',
    state: {
      todos: initialTodos,
      masterEvents: [],
      lastSeq: 0,
      offlineQueue: EMPTY_OFFLINE_QUEUE,
      identity: { source: 'local' }
    },
    notify() {}
  };
}

const lockedTodoArb = fc.record({
  todo_id: fc.stringMatching(/^td_[a-z]{1,4}$/),
  text: fc.string({ minLength: 1, maxLength: 12 }),
  assignee: fc.constant('@me'),
  schedule_kind: fc.constantFrom('once', 'daily', 'weekly'),
  time_hhmm: fc.constant('07:30'),
  once_date: fc.constant('2026-11-25'),
  weekly_dow: fc.constant(5),
  timezone: fc.constant('Asia/Shanghai'),
  done: fc.boolean(),
  enabled: fc.boolean(),
  locked: fc.constant(true),
  skip_next: fc.boolean(),
  ttl_seconds: fc.constant(900),
  tags: fc.constant([]),
  revision: fc.integer({ min: 1, max: 5 })
});

test('property: offline LOCKED edits override any remote sync frame', () => {
  fc.assert(fc.property(
    lockedTodoArb,
    fc.string({ minLength: 1, maxLength: 16 }),
    fc.array(frameArb, { maxLength: 10 }),
    (seed, localText, remoteSpecs) => {
      const ctx = makeOfflineCtx([seed]);
      const saved = recordOfflineTodoSave(
        ctx,
        { ...seed, text: localText, done: false, enabled: true },
        seed
      );
      const remoteFrames = remoteSpecs.map((spec) => syncFrameFrom({
        ...spec,
        entity_id: seed.todo_id,
        revision: 99,
        payload: { ...spec.payload, todo_id: seed.todo_id, revision: 99 }
      }));
      remoteFrames.push({
        seq: 999,
        entity_type: 'todo',
        action: 'upsert',
        entity_id: seed.todo_id,
        revision: 99,
        payload: { ...seed, text: 'remote overwrite', revision: 99 }
      });
      const synced = applySyncBatch(ctx.state, remoteFrames);
      const overlaid = reapplyOfflineOverlay(synced);
      const winner = overlaid.todos.find((t) => t.todo_id === seed.todo_id);
      assert.deepEqual(winner, saved);
      assert.equal(winner.locked, true);
      assert.equal(winner.text, localText);
    }
  ), { numRuns: 250 });
});

test('property: offline save-then-delete of new item empties mutation', () => {
  fc.assert(fc.property(fc.string({ minLength: 1, maxLength: 12 }), (text) => {
    const ctx = makeOfflineCtx([]);
    const created = recordOfflineTodoSave(ctx, {
      text,
      assignee: 'none',
      tags: []
    }, null);
    assert.equal(ctx.state.offlineQueue.mutations.length, 1);
    recordOfflineTodoDelete(ctx, created.todo_id);
    assert.equal(ctx.state.offlineQueue.mutations.length, 0);
    assert.equal(ctx.state.todos.length, 0);
  }), { numRuns: 200 });
});
