import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const RES_ROOT = '../android/app/src/main/res/';
const PROVIDER_PATH =
  '../android/app/src/main/java/com/pocket/calendar/PocketWidgetProvider.kt';

const REMOTE_VIEW_CLASSES = new Set([
  'AdapterViewFlipper',
  'AnalogClock',
  'Button',
  'CheckBox',
  'Chronometer',
  'FrameLayout',
  'GridLayout',
  'GridView',
  'ImageButton',
  'ImageView',
  'LinearLayout',
  'ListView',
  'ProgressBar',
  'RadioButton',
  'RadioGroup',
  'RelativeLayout',
  'StackView',
  'Switch',
  'TextClock',
  'TextView',
  'ViewFlipper',
  'ViewStub'
]);

function readAndroidFile(relPath) {
  return readFileSync(new URL(relPath, import.meta.url), 'utf8');
}

function layoutTagNames(xml) {
  return [...xml.matchAll(/<([A-Za-z][A-Za-z0-9_.]*)\b/g)].map((m) => m[1]);
}

const LAYOUT_REF_RE =
  /android:(?:initialLayout|previewLayout)="@layout\/(\w+)"/g;

test('widget layouts only use @RemoteView-annotated classes', () => {
  const info = readAndroidFile(`${RES_ROOT}xml/pocket_widget_info.xml`);
  const layoutRefs = [...info.matchAll(LAYOUT_REF_RE)].map((m) => m[1]);
  assert.ok(layoutRefs.length >= 1, 'initialLayout is required');
  for (const name of new Set(layoutRefs)) {
    const xml = readAndroidFile(`${RES_ROOT}layout/${name}.xml`);
    for (const tag of layoutTagNames(xml)) {
      assert.ok(
        REMOTE_VIEW_CLASSES.has(tag),
        `${name}.xml uses <${tag}> which lacks @RemoteView and fails ` +
          'RemoteViews inflation ("载入窗口小部件时出现问题")'
      );
    }
    assert.doesNotMatch(
      xml,
      /\?(?:android:)?attr\//,
      `${name}.xml must use explicit @color resources instead of host theme attrs`
    );
  }
});

test('provider only mutates view IDs declared in the widget layout', () => {
  const xml = readAndroidFile(`${RES_ROOT}layout/pocket_widget.xml`);
  const provider = readAndroidFile(PROVIDER_PATH);
  const declared = new Set(
    [...xml.matchAll(/android:id="@\+id\/(\w+)"/g)].map((m) => m[1])
  );
  const referenced = new Set(
    [...provider.matchAll(/R\.id\.(\w+)/g)].map((m) => m[1])
  );
  for (const id of referenced) {
    assert.ok(declared.has(id), `R.id.${id} missing from pocket_widget.xml`);
  }
});
