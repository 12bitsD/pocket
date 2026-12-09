const INLINE_TAG_RE = /(?:^|\s)#([^\s#,，、;；]{1,24})/g;
const INLINE_TIME_RE = /\b([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/;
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
    `(^|[^A-Za-z0-9_@-])${escapeRegex(handle)}(?![A-Za-z0-9_-])`,
    'gi'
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
    cleaned = cleaned.replace(makeHandlePattern(handle), '$1 ');
  }
  return cleaned
    .replace(INLINE_TAG_RE, ' ')
    .replace(INLINE_SCHED_RE, ' ')
    .replace(INLINE_TIME_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const CLOCK_TOKEN_RE = /(^|[^\d:])(\d{1,2}):(\d{2})(?![\d:])/g;
const HANDLE_TOKEN_RE =
  /(^|[^A-Za-z0-9_.@-])@([A-Za-z0-9][\w-]*)(?![\w.-])/g;
const VALID_CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function findInvalidClock(text) {
  for (const m of text.matchAll(CLOCK_TOKEN_RE)) {
    const hhmm = `${m[2].padStart(2, '0')}:${m[3]}`;
    if (!VALID_CLOCK_RE.test(hhmm)) {
      return true;
    }
  }
  return false;
}

function findUnknownAgent(text, agents) {
  const known = new Set(
    agents.filter((a) => a.active !== false).map((a) => a.agent_id)
  );
  for (const m of text.matchAll(HANDLE_TOKEN_RE)) {
    const handle = `@${m[2].toLowerCase()}`;
    if (handle !== '@me' && !known.has(handle)) {
      return handle;
    }
  }
  return '';
}

function resolveDraftClock(raw, composer) {
  const inlineSched = parseInlineSchedule(raw);
  const inlineTime = INLINE_TIME_RE.exec(raw);
  const schedule = inlineSched?.schedule || composer.schedule;
  const time = inlineTime
    ? `${inlineTime[1].padStart(2, '0')}:${inlineTime[2]}`
    : composer.time;
  return { schedule, time };
}

export function validateComposerDraft(text, composer, ctx) {
  const raw = String(text || '');
  if (findInvalidClock(raw)) {
    return '时间格式无效，请使用 00:00–23:59（如 07:30）';
  }
  const unknown = findUnknownAgent(raw, ctx.agents || []);
  if (unknown) {
    return `未找到该 Agent：${unknown}，请先在设置中绑定`;
  }
  const { schedule, time } = resolveDraftClock(raw, composer);
  const isToday = schedule === '今天' ||
    (schedule === '指定日期' && composer.date === ctx.todayIso);
  if (composer.target !== 'none' && isToday && time <= ctx.nowHhmm) {
    return '该时间已过，请选择稍晚时间或明天';
  }
  return '';
}
