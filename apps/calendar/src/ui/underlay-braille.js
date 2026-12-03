import { toMinutes } from '../domain/date-time.js';

const BRAILLE_LEFT = Object.freeze([0x01, 0x02, 0x04, 0x40]);
const BRAILLE_RIGHT = Object.freeze([0x08, 0x10, 0x20, 0x80]);

function setBrailleDot(grid, dims, sx, sy) {
  if (sx < 0 || sx >= dims.subW || sy < 0 || sy >= dims.subH) {
    return;
  }
  const cx = Math.floor(sx / 2);
  const cy = Math.floor(sy / 4);
  const bit = sx % 2 === 0 ? BRAILLE_LEFT[sy % 4] : BRAILLE_RIGHT[sy % 4];
  grid[cy][cx] |= bit;
}

function drawAxisBaseline(grid, dims) {
  for (let sx = 0; sx < dims.subW; sx += 2) {
    setBrailleDot(grid, dims, sx, dims.subH - 3);
  }
  for (let hour = 0; hour <= 24; hour += 6) {
    const tx = Math.min(
      dims.subW - 1, Math.round((hour / 24) * (dims.subW - 1))
    );
    setBrailleDot(grid, dims, tx, dims.subH - 4);
    setBrailleDot(grid, dims, tx, dims.subH - 2);
  }
}

function plotTodoPulses(grid, overlay, dims, timedTodos) {
  for (const td of timedTodos) {
    const ratio = toMinutes(td.time_hhmm) / 1440;
    const sx = Math.min(dims.subW - 1, Math.round(ratio * (dims.subW - 1)));
    for (let y = 3; y <= dims.subH - 3; y += 1) {
      setBrailleDot(grid, dims, sx, y);
    }
    const key = `0:${Math.floor(sx / 2)}`;
    const sym = td.assignee === '@me'
      ? '<span class="mark">◆</span>'
      : '<span class="hi">●</span>';
    overlay.set(key, sym);
  }
}

function plotEventIntervals(grid, overlay, dims, dayEvents) {
  for (const [idx, ev] of dayEvents.entries()) {
    const x1 = Math.max(
      0, Math.round((toMinutes(ev.start_hhmm) / 1440) * (dims.subW - 1))
    );
    const rawX2 = Math.round((toMinutes(ev.end_hhmm) / 1440) * (dims.subW - 1));
    const x2 = Math.min(dims.subW - 1, Math.max(x1 + 2, rawX2));
    const rowBand = 3 + (idx % 3) * 4;
    for (let x = x1; x <= x2; x += 1) {
      setBrailleDot(grid, dims, x, rowBand);
      setBrailleDot(grid, dims, x, rowBand + 1);
    }
    const key = `${Math.floor(rowBand / 4)}:${Math.floor(x1 / 2)}`;
    if (!overlay.has(key)) {
      const sym = ev.reminder_policy === 'alarm'
        ? '<span class="mark">◆</span>'
        : '<span class="hi">▪</span>';
      overlay.set(key, sym);
    }
  }
}

export function buildIntervalBraille(page, dayEvents, timedTodos) {
  const charCols = 48;
  const charRows = 4;
  const dims = { subW: charCols * 2, subH: charRows * 4 };
  const grid = Array.from({ length: charRows }, () => Array(charCols).fill(0));
  const overlay = new Map();
  drawAxisBaseline(grid, dims);
  if (page === 'todo') {
    plotTodoPulses(grid, overlay, dims, timedTodos);
  } else {
    plotEventIntervals(grid, overlay, dims, dayEvents);
  }
  return grid.map((row, rIdx) => row.map((mask, cIdx) => {
    const key = `${rIdx}:${cIdx}`;
    if (overlay.has(key)) {
      return overlay.get(key);
    }
    return mask === 0 ? ' ' : String.fromCodePoint(0x2800 + mask);
  }).join(''));
}
