function normalizeQuote(q) {
  if (typeof q === 'string') {
    return { exact: q, prefix: '', suffix: '' };
  }
  return {
    exact: q?.exact || q?.quote_exact || '',
    prefix: q?.prefix || q?.quote_prefix || '',
    suffix: q?.suffix || q?.quote_suffix || ''
  };
}

function contextScore(text, at, len, q) {
  let score = 0;
  const before = text.slice(Math.max(0, at - q.prefix.length), at);
  if (q.prefix && before.endsWith(q.prefix)) {
    score += 2;
  }
  if (q.suffix && text.slice(at + len).startsWith(q.suffix)) {
    score += 2;
  }
  return score;
}

export function findQuoteRange(plainText, quotes) {
  let best = null;
  for (const raw of quotes || []) {
    const q = normalizeQuote(raw);
    if (!q.exact) {
      continue;
    }
    let at = plainText.indexOf(q.exact);
    while (at >= 0) {
      const score = contextScore(plainText, at, q.exact.length, q) + 1;
      if (!best || score > best.score) {
        best = { start: at, end: at + q.exact.length, score };
      }
      at = plainText.indexOf(q.exact, at + 1);
    }
  }
  return best;
}

const SKIP_ANCESTOR = '.blk-toolbar, .no-print, script, style, textarea';
const BLOCK_TAGS = new Set([
  'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'DIV', 'BLOCKQUOTE', 'ASIDE', 'TR', 'PRE'
]);

function appendBreak(state) {
  if (state.text && !state.text.endsWith('\n')) {
    state.text += '\n';
  }
}

function visitHighlightNode(state, node) {
  if (node.nodeType === 1) {
    const tag = node.tagName;
    if (tag === 'BR' || (BLOCK_TAGS.has(tag) && state.text)) {
      appendBreak(state);
    }
    return;
  }
  const value = node.nodeValue || '';
  if (!value || node.parentElement?.closest('mark.quote-hl')) {
    return;
  }
  const start = state.text.length;
  state.nodes.push({ node, start, end: start + value.length });
  state.text += value;
}

function collectTextNodes(root, doc) {
  const walker = doc.createTreeWalker(root, 5, {
    acceptNode(node) {
      return node.parentElement?.closest(SKIP_ANCESTOR) ? 2 : 1;
    }
  });
  const state = { nodes: [], text: '' };
  while (walker.nextNode()) {
    visitHighlightNode(state, walker.currentNode);
  }
  return state;
}

function wrapIntersections(nodes, range, doc) {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const item = nodes[i];
    const from = Math.max(item.start, range.start);
    const to = Math.min(item.end, range.end);
    if (from >= to) {
      continue;
    }
    const text = item.node.nodeValue;
    const localFrom = from - item.start;
    const localTo = to - item.start;
    const mark = doc.createElement('mark');
    mark.className = 'quote-hl';
    mark.textContent = text.slice(localFrom, localTo);
    const matched = item.node.splitText(localFrom);
    matched.splitText(localTo - localFrom);
    matched.parentNode.replaceChild(mark, matched);
  }
}

function collectDisjointRanges(text, quotes) {
  const taken = [];
  for (const q of quotes || []) {
    const hit = findQuoteRange(text, [q]);
    if (!hit) {
      continue;
    }
    const overlaps = taken.some((r) => hit.start < r.end && hit.end > r.start);
    if (!overlaps) {
      taken.push(hit);
    }
  }
  return taken.sort((a, b) => b.start - a.start);
}

export function applyQuoteHighlights(root, quotes) {
  const canWalk = typeof root?.ownerDocument?.createTreeWalker === 'function';
  if (!root || !quotes?.length || !canWalk) {
    return;
  }
  const doc = root.ownerDocument;
  const { nodes, text } = collectTextNodes(root, doc);
  for (const range of collectDisjointRanges(text, quotes)) {
    wrapIntersections(nodes, range, doc);
  }
}
