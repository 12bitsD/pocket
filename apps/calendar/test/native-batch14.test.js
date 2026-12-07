import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { resolveSharedTextDraft } from '../src/native/native-intents.js';

const ktDir = new URL(
  '../android/app/src/main/java/com/pocket/calendar/',
  import.meta.url
);
const readKt = (name) => readFileSync(new URL(name, ktDir), 'utf8');
const manifest = readFileSync(
  new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url),
  'utf8'
);
const gradle = readFileSync(
  new URL('../android/app/build.gradle', import.meta.url),
  'utf8'
);
const filePaths = readFileSync(
  new URL('../android/app/src/main/res/xml/file_paths.xml', import.meta.url),
  'utf8'
);

test('manifest supports split-screen resize and ACTION_SEND text share', () => {
  assert.match(manifest, /android:resizeableActivity="true"/);
  assert.match(manifest, /android\.intent\.action\.SEND/);
  assert.match(manifest, /android:mimeType="text\/plain"/);
});

test('MainActivity captures ACTION_SEND and pocket://open links', () => {
  const src = readKt('MainActivity.kt');
  assert.match(src, /Intent\.ACTION_SEND/);
  assert.match(src, /Intent\.EXTRA_TEXT/);
  assert.match(src, /consumePendingSharedText/);
  assert.match(src, /consumePendingOpenItem/);
  assert.match(src, /importantForAccessibility/);
});

test('RingingActivity detail entry, lock badge, focus refresh', () => {
  const src = readKt('RingingActivity.kt');
  assert.match(src, /查看详情/);
  assert.match(src, /EXTRA_LOCKED/);
  assert.match(src, /onWindowFocusChanged/);
  const detailIdx = src.indexOf('查看详情');
  const body = src.slice(detailIdx);
  assert.match(body, /MainActivity::class\.java/);
});

test('AlarmRingingService queues simultaneous alarms', () => {
  const src = readKt('AlarmRingingService.kt');
  assert.match(src, /queuedAlarms/);
  assert.equal(
    src.includes('persistRingOutcome(prevKey, EVENT_MISSED)'),
    false
  );
  assert.match(src, /snoozeCounts/);
  assert.match(src, /已贪睡/);
});

test('AppUpdateInstaller uses external files dir and reports progress', () => {
  const src = readKt('AppUpdateInstaller.kt');
  assert.match(src, /getExternalFilesDir/);
  assert.match(src, /onProgress/);
  assert.match(filePaths, /external-files-path/);
});

test('PocketAlarmPlugin runs sync in background and adds haptics', () => {
  const src = readKt('PocketAlarmPlugin.kt');
  assert.match(src, /syncExecutor\.execute/);
  assert.match(src, /fun tickHaptic/);
  assert.match(src, /HapticFeedbackConstants\.CLOCK_TICK/);
  assert.match(src, /allowCoreThreadTimeOut\(true\)/);
  assert.match(src, /notifyListeners\(\s*"updateProgress"/);
  assert.match(gradle, /enableV1Signing false/);
});

test('shared plain text resolves into a clean todo draft title', () => {
  assert.deepEqual(resolveSharedTextDraft('  读这篇架构笔记  '), {
    title: '读这篇架构笔记',
    route: 'none'
  });
  assert.equal(resolveSharedTextDraft('   '), null);
});
