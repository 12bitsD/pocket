import { disposeTimeWheels } from './pickers.js';

const KEY_ATTRS = Object.freeze([
  'id',
  'data-item-key',
  'data-pick-date',
  'data-fold-id',
  'data-filter-tag'
]);

function parseFragment(doc, html) {
  const tpl = doc.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
}

function nodeKey(node) {
  if (node.nodeType !== 1) {
    return '';
  }
  for (const attr of KEY_ATTRS) {
    const val = node.getAttribute(attr);
    if (val) {
      return `${attr}=${val}`;
    }
  }
  return '';
}

function indexKeyedChildren(parent) {
  const map = new Map();
  for (const child of parent.children) {
    const key = nodeKey(child);
    if (key) {
      map.set(`${child.tagName}:${key}`, child);
    }
  }
  return map;
}

function isLivePickerOpen(el) {
  return Boolean(
    el.hasAttribute?.('data-picker-slot') && !el.hidden && el.firstChild
  );
}

function syncInputValue(el, nextEl, activeEl) {
  if (el.type === 'checkbox' || el.type === 'radio') {
    el.checked = nextEl.hasAttribute('checked');
    return;
  }
  const nextVal = nextEl.getAttribute('value') ?? '';
  if (el !== activeEl && el.value !== nextVal) {
    el.value = nextVal;
  }
}

function keepPickerTriggerOpen(el, attrName) {
  if (attrName !== 'aria-expanded' || !el.hasAttribute('data-picker-open')) {
    return false;
  }
  const tid = el.getAttribute('data-picker-target');
  const slot = el.parentElement?.querySelector(`[data-picker-slot="${tid}"]`);
  return Boolean(slot && !slot.hidden && slot.firstChild);
}

function syncAttributes(el, nextEl, activeEl) {
  for (const attr of [...el.attributes]) {
    if (!nextEl.hasAttribute(attr.name)) {
      el.removeAttribute(attr.name);
    }
  }
  for (const attr of nextEl.attributes) {
    const val = keepPickerTriggerOpen(el, attr.name) ? 'true' : attr.value;
    if (el.getAttribute(attr.name) !== val) {
      el.setAttribute(attr.name, val);
    }
  }
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    syncInputValue(el, nextEl, activeEl);
  }
}

function syncTextOnly(el, nextEl) {
  const a = el.firstChild;
  const b = nextEl.firstChild;
  if (!a || !b || el.childNodes.length !== 1 ||
      nextEl.childNodes.length !== 1 ||
      a.nodeType !== 3 || b.nodeType !== 3) {
    return false;
  }
  if (a.nodeValue !== b.nodeValue) {
    a.nodeValue = b.nodeValue;
  }
  return true;
}

function matchExisting(keyed, nextEl, cursor) {
  const key = nodeKey(nextEl);
  if (cursor?.nodeType === 1 && cursor.tagName === nextEl.tagName &&
      nodeKey(cursor) === key) {
    return cursor;
  }
  return key ? keyed.get(`${nextEl.tagName}:${key}`) || null : null;
}

function syncTextChild(parent, nextNode, cursor) {
  if (cursor?.nodeType !== 3) {
    parent.insertBefore(nextNode, cursor);
    return cursor;
  }
  if (cursor.nodeValue !== nextNode.nodeValue) {
    cursor.nodeValue = nextNode.nodeValue;
  }
  return cursor.nextSibling;
}

function reconcileChildren(parent, nextParent, activeEl) {
  const keyed = indexKeyedChildren(parent);
  let cursor = parent.firstChild;
  for (const nextNode of [...nextParent.childNodes]) {
    if (nextNode.nodeType === 3) {
      cursor = syncTextChild(parent, nextNode, cursor);
      continue;
    }
    if (nextNode.nodeType !== 1) {
      continue;
    }
    const match = matchExisting(keyed, nextNode, cursor);
    if (!match) {
      parent.insertBefore(nextNode, cursor);
      continue;
    }
    if (match !== cursor) {
      parent.insertBefore(match, cursor);
    }
    reconcileElement(match, nextNode, activeEl);
    cursor = match.nextSibling;
  }
  while (cursor) {
    const stale = cursor;
    cursor = cursor.nextSibling;
    disposeTimeWheels(stale);
    stale.remove();
  }
}

function reconcileElement(el, nextEl, activeEl) {
  if (isLivePickerOpen(el) && nextEl.hidden) {
    return;
  }
  syncAttributes(el, nextEl, activeEl);
  if (syncTextOnly(el, nextEl) ||
      (el.childNodes.length === 0 && nextEl.childNodes.length === 0)) {
    return;
  }
  reconcileChildren(el, nextEl, activeEl);
}

const CHROME_ONLY_KEYS = new Set([
  'connectionStatus',
  'reconnectAttempt',
  'theme',
  'motionOff',
  'lastSeq',
  'installedApp'
]);

export function isChromeOnlyUpdate(changedKeys, page) {
  if (!changedKeys || changedKeys.size === 0 || page === 'settings') {
    return false;
  }
  for (const key of changedKeys) {
    if (!CHROME_ONLY_KEYS.has(key)) {
      return false;
    }
  }
  return true;
}

export function replayEnterAnimation(content, anim) {
  if (!anim) {
    return;
  }
  if (content.classList.contains(anim) &&
      typeof content.getAnimations === 'function') {
    for (const animInst of content.getAnimations()) {
      if (animInst.target && animInst.target !== content) {
        continue;
      }
      animInst.cancel?.();
      animInst.play?.();
    }
    return;
  }
  content.classList.add(anim);
}

export function reconcileFragment(container, html) {
  if (!html || !container.ownerDocument || !container.firstChild) {
    container.innerHTML = html;
    return;
  }
  const fragment = parseFragment(container.ownerDocument, html);
  reconcileChildren(container, fragment, container.ownerDocument.activeElement);
}

export function reconcileHtml(container, html) {
  if (!container.ownerDocument || !container.firstElementChild) {
    container.innerHTML = html;
    return;
  }
  const fragment = parseFragment(container.ownerDocument, html);
  const root = container.firstElementChild;
  const nextRoot = fragment.firstElementChild;
  if (!nextRoot || fragment.children.length !== 1 ||
      container.children.length !== 1 || root.tagName !== nextRoot.tagName) {
    container.innerHTML = html;
    return;
  }
  reconcileElement(root, nextRoot, container.ownerDocument.activeElement);
}
