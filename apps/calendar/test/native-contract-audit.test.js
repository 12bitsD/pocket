import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const KT_ROOT = '../android/app/src/main/java/com/pocket/calendar/';
const RES_ROOT = '../android/app/src/main/res/';

function readKt(name) {
  return readFileSync(new URL(KT_ROOT + name, import.meta.url), 'utf8');
}

function readRes(name) {
  return readFileSync(new URL(RES_ROOT + name, import.meta.url), 'utf8');
}

test('APK installer follows redirects and keeps namespace', () => {
  const src = readKt('AppUpdateInstaller.kt');
  assert.match(src, /instanceFollowRedirects\s*=\s*false/);
  assert.match(src, /HTTP_MOVED_PERM/);
  assert.match(src, /308/);
  assert.match(src, /getHeaderField\("Location"\)/);
  assert.match(src, /resolveRedirect/);
});

test('update plugin localizes socket errors and defers prompt', () => {
  const plugin = readKt('PocketAlarmPlugin.kt');
  assert.match(plugin, /describeUpdateError/);
  assert.match(plugin, /UnknownHostException/);
  assert.match(plugin, /SocketException/);
  assert.match(plugin, /requestNotificationPermissionIfNeeded/);
  const main = readKt('MainActivity.kt');
  const onCreate = /override fun onCreate[\s\S]*?\n    }/.exec(main)?.[0] || '';
  const asksOnBoot = onCreate.includes('requestNotificationPermissionIfNeeded');
  assert.equal(asksOnBoot, false);
});

test('ringing screen uses dp clock, volume snooze, auto timeout', () => {
  const src = readKt('RingingActivity.kt');
  const blockRe = /clockView = monoText[\s\S]*?\n        }/;
  const clockBlock = blockRe.exec(src)?.[0] || '';
  assert.match(clockBlock, /COMPLEX_UNIT_DIP/);
  assert.match(src, /override fun onKeyDown/);
  assert.match(src, /KEYCODE_VOLUME_DOWN/);
  assert.match(src, /AUTO_DISMISS_MS/);
  assert.equal(src.includes('SYSTEM ALARMCLOCK'), false);
});

test('dark splash color and forceDark guard exist', () => {
  const rel = `${RES_ROOT}values-night/colors.xml`;
  const nightPath = new URL(rel, import.meta.url);
  assert.equal(existsSync(nightPath), true);
  assert.match(readRes('values-night/colors.xml'), /#191816/i);
  assert.match(readRes('values/styles.xml'), /forceDarkAllowed">false</);
});

test('offline flush records conflict notice when dropping mutations', () => {
  const src = readFileSync(
    new URL('../src/state/offline-flush.js', import.meta.url),
    'utf8'
  );
  assert.match(src, /lastSyncConflict/);
});
