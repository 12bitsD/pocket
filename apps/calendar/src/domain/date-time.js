const HTML_ESCAPES = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
});

export const DOW_LABELS = Object.freeze([
  '周日', '周一', '周二', '周三', '周四', '周五', '周六'
]);

export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => HTML_ESCAPES[ch]
  );
}

export function pad2(num) {
  return String(num).padStart(2, '0');
}

export function formatDateParts(dateObj) {
  const year = dateObj.getFullYear();
  const month = pad2(dateObj.getMonth() + 1);
  const day = pad2(dateObj.getDate());
  return `${year}-${month}-${day}`;
}

export function parseIsoParts(dateIso) {
  const parts = String(dateIso).split('-').map(Number);
  return [parts[0], parts[1] - 1, parts[2]];
}

export function dateViewPatch(dateIso) {
  return {
    selectedDate: dateIso,
    viewYear: Number(dateIso.slice(0, 4)),
    viewMonth: Number(dateIso.slice(5, 7)) - 1
  };
}

export function localDateIso(offsetDays, baseDate) {
  const anchor = baseDate ? new Date(baseDate.getTime()) : new Date();
  anchor.setHours(0, 0, 0, 0);
  anchor.setDate(anchor.getDate() + (offsetDays || 0));
  return formatDateParts(anchor);
}

export function addDaysIso(dateIso, deltaDays) {
  const [year, monthIdx, day] = parseIsoParts(dateIso);
  const dateObj = new Date(year, monthIdx, day + deltaDays);
  return formatDateParts(dateObj);
}

export function dayNumberFromIso(dateIso) {
  const year = Number(dateIso.slice(0, 4));
  const month = Number(dateIso.slice(5, 7));
  const day = Number(dateIso.slice(8, 10));
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

const PAD100 = Object.freeze(
  Array.from({ length: 100 }, (_, i) => (i < 10 ? `0${i}` : String(i)))
);

export function isoFromDayNumber(dayNum) {
  const z = dayNum + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) / 365
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = String(yoe + era * 400 + (month <= 2 ? 1 : 0)).padStart(4, '0');
  return `${year}-${PAD100[month]}-${PAD100[day]}`;
}

export function isoWeekday(dateIso) {
  const [year, monthIdx, day] = parseIsoParts(dateIso);
  return new Date(year, monthIdx, day).getDay();
}

export function mondayIndexFromIso(dateIso) {
  return (isoWeekday(dateIso) + 6) % 7;
}

export function toMinutes(hhmm) {
  const [hours, mins] = String(hhmm || '00:00').split(':').map(Number);
  return hours * 60 + mins;
}

export function minutesToHhmm(totalMinutes) {
  const clamped = Math.max(0, Math.min(1439, Math.trunc(totalMinutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

export function localDateTimeMs(dateIso, hhmm) {
  const [year, monthIdx, day] = parseIsoParts(dateIso);
  const [hours, mins] = String(hhmm || '00:00').split(':').map(Number);
  return new Date(year, monthIdx, day, hours, mins, 0, 0).getTime();
}

export function formatDelta(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  if (mins < 60) {
    return `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${pad2(rem)}m`;
}

export function formatCountdownText(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  if (mins < 60) {
    return `${mins} 分钟`;
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hours} 小时` : `${hours} 小时 ${rem} 分`;
}

export function formatChineseDate(dateIso) {
  const [, monthIdx, day] = parseIsoParts(dateIso);
  const dow = DOW_LABELS[isoWeekday(dateIso)] || '';
  return `${monthIdx + 1}月${day}日 ${dow}`;
}

export function formatDurationLabel(start, end) {
  const mins = Math.max(15, toMinutes(end) - toMinutes(start));
  if (mins % 60 === 0) {
    return `${mins / 60}h`;
  }
  return mins % 30 === 0 ? `${Math.floor(mins / 60)}.5h` : `${mins}m`;
}

export function buildMonthCells(year, month, weekStart = 1) {
  const startOffset = (new Date(year, month, 1).getDay() + 7 - weekStart) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const total = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const cells = [];
  for (let i = 0; i < total; i += 1) {
    const dt = new Date(year, month, 1 - startOffset + i);
    cells.push({
      iso: formatDateParts(dt),
      day: dt.getDate(),
      outside: dt.getMonth() !== month
    });
  }
  return cells;
}

export function computeMonthFetchRange(year, month) {
  const cells = buildMonthCells(year, month);
  return {
    startDate: cells[0].iso,
    endDate: cells[cells.length - 1].iso
  };
}

export function computeDefaultSyncRange(todayIso) {
  const [year, monthIdx] = parseIsoParts(todayIso);
  const grid = computeMonthFetchRange(year, monthIdx);
  return {
    startDate: grid.startDate,
    endDate: addDaysIso(grid.startDate, 62)
  };
}
