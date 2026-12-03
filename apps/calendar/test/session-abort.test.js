import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { runSafely } from '../src/ui/mobile-ux.js';
import {
  createDeviceServerHarness,
  waitForStore
} from './helpers/store-test-kit.js';

function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createAbortAwareFetch(srv, firstCallGate, signals) {
  let callCount = 0;
  return async (url, init) => {
    callCount += 1;
    signals.push(init?.signal ?? null);
    if (callCount === 1) {
      if (init?.signal?.aborted) {
        throw abortError();
      }
      await Promise.race([
        firstCallGate.promise,
        new Promise((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(abortError()),
            { once: true }
          );
        })
      ]);
    }
    return srv.fetchImpl(url, init);
  };
}

test('switching session aborts in-flight bootstrap fetch with AbortSignal',
  async () => {
    const srv = createDeviceServerHarness();
    const gate = createDeferred();
    const signals = [];
    const store = createAppStore({
      fetchImpl: createAbortAwareFetch(srv, gate, signals),
      WebSocketImpl: srv.socketCtor,
      reconnectBaseMs: 25
    });

    const firstBoot = store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'aaa'
    });
    const firstRejection = assert.rejects(
      firstBoot,
      (err) => err?.name === 'AbortError'
    );
    await new Promise((resolve) => setImmediate(resolve));

    await store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'bbb'
    });
    gate.resolve();
    await firstRejection;

    assert.ok(signals[0], 'first RPC must receive an AbortSignal');
    assert.equal(signals[0].aborted, true);
    await waitForStore(
      store,
      (st) => st.connectionStatus === 'online',
      'bbb comes online without stale AbortError marking it offline'
    );
    assert.equal(store.getState().namespace, 'bbb');
    store.destroy();
  });

test('disconnect aborts session signal and runSafely ignores AbortError',
  async () => {
    const srv = createDeviceServerHarness();
    const gate = createDeferred();
    const signals = [];
    const store = createAppStore({
      fetchImpl: createAbortAwareFetch(srv, gate, signals),
      WebSocketImpl: srv.socketCtor,
      reconnectBaseMs: 25
    });
    const toasts = [];
    const toastEl = {
      classList: { add() {}, remove() {} },
      set textContent(msg) { toasts.push(msg); }
    };
    const ui = {
      doc: {
        querySelector: (sel) => (sel === '#toast' ? toastEl : null)
      },
      toastTimer: null
    };

    const pendingBoot = store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'aaa'
    });
    const safe = runSafely(ui, pendingBoot, 'connected');
    await new Promise((resolve) => setImmediate(resolve));
    store.disconnectCloud();
    gate.resolve();
    const result = await safe;

    assert.equal(result, null);
    assert.equal(signals[0]?.aborted, true);
    assert.deepEqual(toasts, []);
    assert.equal(store.getState().mode, 'demo');
    clearTimeout(ui.toastTimer);
    store.destroy();
  });

test('underlay exposes buildTopbarMeta instead of test-only buildTtyBarHtml',
  async () => {
    const underlay = await import('../src/ui/underlay.js');
    assert.equal(typeof underlay.buildTopbarMeta, 'function');
    assert.equal(underlay.buildTtyBarHtml, undefined);
  });
