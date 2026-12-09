const LATIN_RUN_RE = /[A-Za-z0-9]+(?:[-_./+][A-Za-z0-9]+)*/g;
const SKIP_SELECTOR =
  '.inline-code, .inline-math, .katex, .mention-chip, .tag-inline, ' +
  '.blk-toolbar, .no-print, .lat-run, textarea, script, style';

const IDEOGRAPH_RANGES = Object.freeze([
  [0x3040, 0x30ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0x20000, 0x2fa1f]
]);

function isIdeograph(ch) {
  if (!ch) {
    return false;
  }
  const cp = ch.codePointAt(0);
  return IDEOGRAPH_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
}

function lastCodePoint(str) {
  return str ? String.fromCodePoint(str.codePointAt(str.length - 1)) : '';
}

function firstCodePoint(str) {
  return str ? String.fromCodePoint(str.codePointAt(0)) : '';
}

export function planCjkSpacing(text) {
  const src = String(text || '');
  const parts = [];
  let last = 0;
  for (const m of src.matchAll(LATIN_RUN_RE)) {
    const at = m.index;
    const end = at + m[0].length;
    if (at > last) {
      parts.push({ text: src.slice(last, at) });
    }
    parts.push({
      text: m[0],
      padStart: isIdeograph(lastCodePoint(src.slice(0, at))),
      padEnd: isIdeograph(firstCodePoint(src.slice(end)))
    });
    last = end;
  }
  if (last < src.length || parts.length === 0) {
    parts.push({ text: src.slice(last) });
  }
  return parts;
}

export function supportsNativeAutospace(doc = globalThis.document) {
  if (!doc?.body || !globalThis.CSS?.supports?.('text-autospace', 'normal')) {
    return false;
  }
  const probe = doc.createElement('span');
  probe.style.cssText =
    'position:fixed;visibility:hidden;white-space:nowrap;font-size:32px;';
  probe.textContent = '汉A';
  doc.body.appendChild(probe);
  try {
    probe.style.textAutospace = 'no-autospace';
    const plain = probe.getBoundingClientRect().width;
    probe.style.textAutospace = 'normal';
    return probe.getBoundingClientRect().width - plain > 0.5;
  } finally {
    probe.remove();
  }
}

function wrapTextNode(node, doc) {
  const parts = planCjkSpacing(node.nodeValue);
  if (!parts.some((p) => p.padStart || p.padEnd)) {
    return;
  }
  const frag = doc.createDocumentFragment();
  for (const part of parts) {
    if (!part.padStart && !part.padEnd) {
      frag.appendChild(doc.createTextNode(part.text));
      continue;
    }
    const span = doc.createElement('span');
    span.className = 'lat-run';
    if (part.padStart) {
      span.dataset.ps = '1';
    }
    if (part.padEnd) {
      span.dataset.pe = '1';
    }
    span.textContent = part.text;
    frag.appendChild(span);
  }
  node.parentNode.replaceChild(frag, node);
}

export function applyCjkSpacing(root, doc = globalThis.document) {
  if (!root || typeof doc?.createTreeWalker !== 'function') {
    return;
  }
  const walker = doc.createTreeWalker(root, 4, {
    acceptNode(node) {
      return node.parentElement?.closest(SKIP_SELECTOR) ? 2 : 1;
    }
  });
  const targets = [];
  while (walker.nextNode()) {
    targets.push(walker.currentNode);
  }
  for (const node of targets) {
    wrapTextNode(node, doc);
  }
}
