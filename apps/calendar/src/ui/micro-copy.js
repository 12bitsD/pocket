import { DOW_LABELS } from '../domain/date-time.js';
import { normalizeTodoTags } from '../domain/todo-model.js';

export function formatHhmmShort(raw) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(raw || '').trim());
  if (!m) {
    return String(raw || '');
  }
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export function parseTagsPreview(raw) {
  const cleaned = String(raw || '')
    .replace(/#/g, ' ')
    .replace(/[,，、;；]/g, ' ');
  return normalizeTodoTags(cleaned.split(/\s+/))
    .map((t) => `#${t}`)
    .join(' ');
}

export function resolveRouteSummaryText(draft) {
  if (draft.route === 'event') {
    const dow = draft.repeat === '每周'
      ? DOW_LABELS[Number(draft.weeklyDow) ?? 5]
      : '';
    return draft.repeat === '每周' ? `每${dow}` : String(draft.repeat || '');
  }
  if (draft.route === 'none') {
    return '仅待办 · 不设唤醒';
  }
  const lock = draft.locked ? ' · 本机锁' : '';
  return `单次 · ${draft.repeat}${lock}`;
}

export function describeDotLegend(dotCls) {
  if (dotCls === 'alarm') {
    return '朱砂点：本机响铃或执行异常';
  }
  if (dotCls === 'ok') {
    return '松烟绿点：已完成';
  }
  return '墨点：普通安排（灰点为已结束）';
}
