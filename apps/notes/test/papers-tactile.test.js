import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { NotesStore } from '../src/state/store.js';
import { PaperAudioEngine, SOUND_RECIPES } from '../src/ui/paper-audio.js';
import { bindTactileFeedback, resolveFeedbackCue } from '../src/ui/tactile.js';

function fakeAudioContext() {
  const log = [];
  const param = () => ({
    value: 1,
    setValueAtTime: (v) => log.push(v),
    exponentialRampToValueAtTime: () => {}
  });
  const node = () => ({
    connect() {},
    start() {},
    stop() {},
    frequency: param(),
    gain: param(),
    Q: param()
  });
  return {
    log,
    state: 'running',
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: async () => {},
    suspend: async () => {},
    createGain: node,
    createOscillator: node,
    createBiquadFilter: () => ({ ...node(), type: 'lowpass' }),
    createBufferSource: () => ({ ...node(), buffer: null }),
    createBuffer: (_ch, len) => ({
      getChannelData: () => new Float32Array(len)
    })
  };
}

test('All 10 tactile cues synthesize warm low-frequency sounds safely', () => {
  const names = Object.keys(SOUND_RECIPES);
  assert.equal(names.length, 10);
  for (const recipe of Object.values(SOUND_RECIPES)) {
    if (recipe.tone) {
      assert.ok(recipe.tone[0] <= 210, 'fundamental stays warm & low');
      assert.ok(recipe.tone[2] <= 0.14, 'short physical decay');
    }
  }
  const ctx = fakeAudioContext();
  const engine = new PaperAudioEngine(() => ctx);
  let t = 1000;
  const prevNow = Date.now;
  Date.now = () => t;
  try {
    for (const cue of names) {
      t += 50;
      assert.equal(engine.play(cue), true, cue);
    }
    assert.equal(engine.play('record'), false, 'rate-limits rapid repeats');
  } finally {
    Date.now = prevNow;
  }
});

test('Feedback router maps interactions to cues and respects mute', () => {
  const el = (html) => ({
    matches: (sel) => {
      if (sel.includes('[data-toggle-task]')) {
        return html.includes('toggle-task');
      }
      if (sel.includes('data-set-space')) {
        return html.includes('set-space');
      }
      if (sel.includes('data-delete-block')) {
        return html.includes('delete-block');
      }
      if (sel.includes('data-pop-index')) {
        return html.includes('pop-index');
      }
      return sel.includes('button');
    },
    closest: () => el(html)
  });
  assert.equal(resolveFeedbackCue(el('data-toggle-task')), 'complete');
  assert.equal(resolveFeedbackCue(el('data-set-space')), 'page');
  assert.equal(resolveFeedbackCue(el('data-delete-block')), 'delete');
  assert.equal(resolveFeedbackCue(el('data-pop-index')), 'commit');
  assert.equal(resolveFeedbackCue(el('button')), 'tap');

  const store = new NotesStore();
  const played = [];
  const fakeEngine = { play: (c) => played.push(c), unlock() {}, suspend() {} };
  const listeners = new Map();
  const root = { addEventListener: (k, fn) => listeners.set(k, fn) };
  bindTactileFeedback(root, store, fakeEngine);
  store.flash('同步失败: 网络超时');
  assert.deepEqual(played, ['error']);
  store.prefs.sound = false;
  store.flash('连接失败');
  assert.equal(played.length, 1);
});

test('Tactile CSS respects reduced motion and avoids layout thrash', () => {
  const css = readFileSync(
    new URL('../src/styles/tactile.css', import.meta.url), 'utf8'
  );
  assert.match(css, /prefers-reduced-motion: reduce/);
  const keyframes = css.match(/@keyframes[^{]+\{[^@]+\}/g) || [];
  assert.ok(keyframes.length >= 8);
  for (const kf of keyframes) {
    assert.doesNotMatch(kf, /\b(width|height|top|left|margin|padding):/);
  }
});
