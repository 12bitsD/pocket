const LATIN_WORD_RE = /^[A-Za-z0-9_\-'.]+$/;

function fallbackTokens(text) {
  return String(text || '').match(/[A-Za-z0-9_\-'.]+|\s+|./gu) || [];
}

export function segmentDiffTokens(text) {
  const src = String(text || '');
  if (typeof globalThis.Intl?.Segmenter !== 'function') {
    return fallbackTokens(src);
  }
  const seg = new globalThis.Intl.Segmenter('zh-CN', { granularity: 'word' });
  const out = [];
  for (const part of seg.segment(src)) {
    const s = part.segment;
    const prev = out[out.length - 1];
    if (LATIN_WORD_RE.test(s) && prev && LATIN_WORD_RE.test(prev)) {
      out[out.length - 1] = prev + s;
    } else {
      out.push(s);
    }
  }
  return out;
}

function lcsTable(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = Array.from({ length: rows }, () => new Uint16Array(cols));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  return dp;
}

function pushSpan(spans, op, text) {
  if (!text) {
    return;
  }
  const last = spans[spans.length - 1];
  if (last && last.op === op) {
    last.text += text;
  } else {
    spans.push({ op, text });
  }
}

function similarity(a, b) {
  const max = Math.max(a.length, b.length, 1);
  const common = lcsTable(a, b)[0][0];
  return (2 * common) / (a.length + b.length || max);
}

function refineReplace(spans, delToks, addToks) {
  const a = delToks.join('');
  const b = addToks.join('');
  const totalLen = a.length + b.length;
  if (totalLen <= 24 && similarity([...a], [...b]) > 0.4) {
    const chars = diffByTokens([...a], [...b]);
    for (const s of chars) {
      pushSpan(spans, s.op, s.text);
    }
    return;
  }
  pushSpan(spans, 'del', a);
  pushSpan(spans, 'add', b);
}

function isEqualAt(a, b, i, j) {
  return i < a.length && j < b.length && a[i] === b[j];
}

function scanHunk(a, b, dp, start) {
  let i = start.i;
  let j = start.j;
  while ((i < a.length || j < b.length) && !isEqualAt(a, b, i, j)) {
    const preferAdd =
      j < b.length && (i >= a.length || dp[i][j + 1] >= dp[i + 1][j]);
    if (preferAdd) {
      j += 1;
    } else {
      i += 1;
    }
  }
  return { i, j };
}

function diffByTokens(a, b) {
  const dp = lcsTable(a, b);
  const spans = [];
  let pos = { i: 0, j: 0 };
  while (pos.i < a.length || pos.j < b.length) {
    if (isEqualAt(a, b, pos.i, pos.j)) {
      pushSpan(spans, 'eq', a[pos.i]);
      pos = { i: pos.i + 1, j: pos.j + 1 };
      continue;
    }
    const next = scanHunk(a, b, dp, pos);
    refineReplace(
      spans,
      a.slice(pos.i, next.i),
      b.slice(pos.j, next.j)
    );
    pos = next;
  }
  return spans;
}

const MAX_LCS_CELLS = 400000;
const MAX_LCS_TOKENS = 4000;

function trimCommonEdges(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  return {
    head: a.slice(0, start).join(''),
    midA: a.slice(start, endA),
    midB: b.slice(start, endB),
    tail: a.slice(endA).join('')
  };
}

function withinLcsBudget(a, b) {
  return (
    a.length + b.length <= MAX_LCS_TOKENS &&
    a.length * b.length <= MAX_LCS_CELLS
  );
}

export function diffInlineText(before, after) {
  const a = segmentDiffTokens(before);
  const b = segmentDiffTokens(after);
  const edges = trimCommonEdges(a, b);
  const spans = [];
  pushSpan(spans, 'eq', edges.head);
  if (withinLcsBudget(edges.midA, edges.midB)) {
    for (const s of diffByTokens(edges.midA, edges.midB)) {
      pushSpan(spans, s.op, s.text);
    }
  } else {
    pushSpan(spans, 'del', edges.midA.join(''));
    pushSpan(spans, 'add', edges.midB.join(''));
  }
  pushSpan(spans, 'eq', edges.tail);
  return spans;
}
