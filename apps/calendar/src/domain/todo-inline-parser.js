const INLINE_TAG_RE = /(?:^|\s)#([^\s#,，、;；]{1,24})/g;
const INLINE_TIME_RE = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;
const INLINE_DOW_MAP = Object.freeze({
  '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6
});
const INLINE_SCHED_RE = /(?:^|\s)(今天|明天|每天|工作日|每周([一二三四五六日天])?)(?=\s|$)/;

export function normalizeTodoTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || '').split(/[\s,，、;；]+/);
  const out = [];
  for (const item of list) {
    const clean = String(item || '')
      .trim()
      .replace(/^#+/, '')
      .trim()
      .slice(0, 24);
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
    if (out.length >= 8) {
      break;
    }
  }
  return out;
}

export function parseInlineTags(rawText) {
  const matches = [];
  const text = String(rawText || '');
  for (const m of text.matchAll(INLINE_TAG_RE)) {
    if (m[1]) {
      matches.push(m[1]);
    }
  }
  return normalizeTodoTags(matches);
}

function escapeRegex(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortedCandidateHandles(agentIds) {
  const unique = new Set(['@me', ...(agentIds || []).filter(Boolean)]);
  return [...unique].sort((a, b) => b.length - a.length);
}

function makeHandlePattern(handle) {
  return new RegExp(
    `(?<![A-Za-z0-9_@-])${escapeRegex(handle)}(?![A-Za-z0-9_-])`,
    'g'
  );
}

export function parseInlineTokens(rawText, agentIds) {
  const text = String(rawText || '');
  const target = sortedCandidateHandles(agentIds)
    .find((h) => makeHandlePattern(h).test(text)) || null;
  const match = INLINE_TIME_RE.exec(text);
  const time = match ? `${match[1].padStart(2, '0')}:${match[2]}` : null;
  return { target, time };
}

export function parseInlineSchedule(rawText) {
  const match = INLINE_SCHED_RE.exec(String(rawText || ''));
  if (!match) {
    return null;
  }
  const token = match[1];
  if (token.startsWith('每周')) {
    return { schedule: '每周', weeklyDow: INLINE_DOW_MAP[match[2] || '五'] ?? 5 };
  }
  return { schedule: token, weeklyDow: null };
}

export function cleanInlineTokens(rawText, agentIds) {
  let cleaned = String(rawText || '');
  for (const handle of sortedCandidateHandles(agentIds)) {
    cleaned = cleaned.replace(makeHandlePattern(handle), ' ');
  }
  return cleaned
    .replace(INLINE_TAG_RE, ' ')
    .replace(INLINE_SCHED_RE, ' ')
    .replace(INLINE_TIME_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
