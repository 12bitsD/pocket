const MIRROR_PROPS = Object.freeze([
  'boxSizing',
  'width',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'lineHeight',
  'tabSize',
  'whiteSpace',
  'overflowWrap',
  'wordBreak',
  'textAutospace'
]);

const mirrorCache = new WeakMap();

export function autoResizeTextarea(ta) {
  const prevRows = ta.getAttribute?.('rows');
  ta.setAttribute?.('rows', '1');
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(34, ta.scrollHeight)}px`;
  if (prevRows && prevRows !== '1') {
    ta.setAttribute?.('rows', prevRows);
  }
}

function getMirror(doc) {
  let el = mirrorCache.get(doc);
  if (!el) {
    el = doc.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;top:-9999px;left:-9999px;visibility:hidden;' +
      'pointer-events:none;white-space:pre-wrap;';
    mirrorCache.set(doc, el);
  }
  if (!el.isConnected) {
    doc.body.appendChild(el);
  }
  return el;
}

function buildMirror(doc, ta, cs) {
  const el = getMirror(doc);
  for (const prop of MIRROR_PROPS) {
    el.style[prop] = cs[prop];
  }
  const caret = ta.selectionStart ?? 0;
  const tail = ta.value.slice(caret + 1);
  el.textContent = ta.value.slice(0, caret);
  const marker = doc.createElement('span');
  marker.textContent = ta.value.slice(caret, caret + 1) || '\u200b';
  el.appendChild(marker);
  el.appendChild(doc.createTextNode(tail));
  if (!tail || tail.endsWith('\n')) {
    el.appendChild(doc.createTextNode('\u200b'));
  }
  return { el, marker };
}

function measureMirrorLines(el, marker, cs) {
  const num = (v) => parseFloat(v) || 0;
  const fontSize = num(cs.fontSize) || 16;
  const lh = num(cs.lineHeight) || fontSize * 1.6;
  const topChrome = num(cs.paddingTop) + num(cs.borderTopWidth);
  const bottomChrome = num(cs.paddingBottom) + num(cs.borderBottomWidth);
  const contentH = Math.max(lh, el.scrollHeight - topChrome - bottomChrome);
  const total = Math.max(1, Math.round(contentH / lh));
  const offset = marker.offsetTop - topChrome;
  return { line: Math.max(1, Math.round(offset / lh) + 1), total };
}

function measureCaretLine(ta) {
  if (!ta.isConnected || typeof globalThis.getComputedStyle !== 'function') {
    return null;
  }
  const doc = ta.ownerDocument || globalThis.document;
  if (!doc?.body) {
    return null;
  }
  const cs = globalThis.getComputedStyle(ta);
  const { el, marker } = buildMirror(doc, ta, cs);
  return measureMirrorLines(el, marker, cs);
}

export function isCaretAtVisualEdge(ta, isUp) {
  const measured = measureCaretLine(ta);
  if (measured) {
    return isUp ? measured.line <= 1 : measured.line >= measured.total;
  }
  const before = ta.value.slice(0, ta.selectionStart);
  const after = ta.value.slice(ta.selectionStart);
  return isUp ? !before.includes('\n') : !after.includes('\n');
}

export function focusBlockAt(store, blockId, offset = 0) {
  store.ui.editingBlockId = blockId;
  store.ui.caretTarget = { blockId, offset };
  store.emitUi();
}

export function insertParagraphAfter(store, noteId, afterId) {
  return store.insertBlockAfter(
    noteId, afterId, { kind: 'paragraph', text: '' }, '继续写作'
  );
}
