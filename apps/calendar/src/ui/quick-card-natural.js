import { addDaysIso, isoWeekday, pad2 } from '../domain/date-time.js';

const DAY_OFFSETS = Object.freeze({
  今天: 0,
  今早: 0,
  今晚: 0,
  明天: 1,
  明早: 1,
  明晚: 1,
  后天: 2,
  大后天: 3
});
const DOW_WORDS = Object.freeze({
  日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6
});
const PM_WORDS = Object.freeze(['下午', '晚上', '傍晚', '明晚', '今晚']);

function nextWeeklyIso(todayIso, targetDow) {
  const cur = isoWeekday(todayIso);
  const delta = (targetDow - cur + 7) % 7 || 7;
  return addDaysIso(todayIso, delta);
}

function extractDayWord(text, todayIso) {
  const dayRe = /(大后天|后天|明早|明晚|明天|今早|今晚|今天)/;
  const match = dayRe.exec(text);
  if (match) {
    return {
      text: text.replace(match[0], ' '),
      date: addDaysIso(todayIso, DAY_OFFSETS[match[1]])
    };
  }
  const weekRe = /(下?周|星期|礼拜)([一二三四五六日天])/;
  const wMatch = weekRe.exec(text);
  if (!wMatch) {
    return { text, date: null };
  }
  const base = nextWeeklyIso(todayIso, DOW_WORDS[wMatch[2]]);
  const date = wMatch[1] === '下周' ? addDaysIso(base, 7) : base;
  return { text: text.replace(wMatch[0], ' '), date };
}

function extractTags(text) {
  const tags = [];
  const next = text.replace(/(?:^|\s)#([^\s#@]+)/g, (_m, tag) => {
    tags.push(tag);
    return ' ';
  });
  return { text: next, tags };
}

function extractRoute(text, agents) {
  let route = null;
  const next = text.replace(/(?:^|\s)@([\w-]+)(?=\s|$)/g, (m, name) => {
    const cand = `@${name}`;
    if (cand === '@me' || agents.some((a) => a.agent_id === cand)) {
      route = cand;
      return ' ';
    }
    return m;
  });
  return { text: next, route };
}

function resolveClockHour(hour, hasPm, hasAm) {
  if (hasPm && hour < 12) {
    return hour + 12;
  }
  if (hasAm && hour === 12) {
    return 0;
  }
  return hour;
}

function extractChineseTime(text, hasPm, hasAm) {
  const re = /(\d{1,2})\s*点(?:(半)|(\d{1,2})\s*分?)?/;
  const match = re.exec(text);
  if (!match) {
    return null;
  }
  const rawHour = Number(match[1]);
  const min = match[2] ? 30 : Number(match[3] || 0);
  if (rawHour > 23 || min > 59) {
    return null;
  }
  const hour = resolveClockHour(rawHour, hasPm, hasAm);
  const time = `${pad2(hour)}:${pad2(min)}`;
  return { text: text.replace(match[0], ' '), time };
}

function extractTimeToken(text) {
  const hasPm = PM_WORDS.some((w) => text.includes(w));
  const hasAm = /上午|早上|早晨|明早|今早/.test(text);
  const colon = /(?:^|\s)(\d{1,2}):(\d{2})(?=\s|$)/.exec(text);
  if (colon) {
    const hour = Number(colon[1]);
    const min = Number(colon[2]);
    if (hour <= 23 && min <= 59) {
      return {
        text: text.replace(colon[0].trim(), ' '),
        time: `${pad2(hour)}:${pad2(min)}`
      };
    }
  }
  return extractChineseTime(text, hasPm, hasAm) || { text, time: null };
}

function stripDayPeriodWords(text) {
  return text
    .replace(/(上午|下午|晚上|傍晚|早上|早晨|中午)(?=\s|$)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseInlineTitleHints(rawText, todayIso, agents = []) {
  const day = extractDayWord(String(rawText || ''), todayIso);
  const tagRes = extractTags(day.text);
  const routeRes = extractRoute(tagRes.text, agents);
  const timeRes = extractTimeToken(routeRes.text);
  return {
    title: stripDayPeriodWords(timeRes.text),
    route: routeRes.route,
    tags: tagRes.tags,
    start: timeRes.time,
    date: day.date
  };
}
