import { escapeHtml } from '../domain/date-time.js';
import { searchScheduleItems } from '../domain/schedule-tools.js';

function highlightMatch(text, query) {
  const raw = String(text || '');
  const q = String(query || '').trim();
  if (!q) {
    return escapeHtml(raw);
  }
  const idx = raw.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) {
    return escapeHtml(raw);
  }
  return escapeHtml(raw.slice(0, idx)) +
    `<mark>${escapeHtml(raw.slice(idx, idx + q.length))}</mark>` +
    escapeHtml(raw.slice(idx + q.length));
}

function formatSearchDate(iso, todayIso) {
  if (!iso) {
    return '';
  }
  const [y, m, d] = iso.split('-').map(Number);
  const curYear = String(todayIso || '').slice(0, 4);
  const prefix = String(y) === curYear ? '' : `${y}年`;
  return `${prefix}${m}月${d}日`;
}

function buildResultRowHtml(hit, query, todayIso) {
  const kindLabel = hit.kind === 'event' ? '日程' : '待办';
  const gotoVal = `${hit.kind}:${hit.id}:${hit.dateIso}`;
  const dateText = formatSearchDate(hit.dateIso, todayIso) || kindLabel;
  return `<div class="row compact">
    <button class="row-ultra-btn" type="button"
      data-search-goto="${escapeHtml(gotoVal)}">
      <span class="row-time">${escapeHtml(dateText)}</span>
      <span class="row-main">
        <span class="row-title">${highlightMatch(hit.title, query)}</span>
        <span class="row-meta">${escapeHtml(kindLabel)} · ` +
        `${highlightMatch(hit.meta, query)}</span>
      </span>
    </button>
  </div>`;
}

export function renderSearchResultsHtml(state, query) {
  const q = String(query || '');
  const hits = searchScheduleItems(state, q);
  if (!q.trim()) {
    return '<div class="empty unboxed">输入关键词快速定位日程与待办</div>';
  }
  if (hits.length === 0) {
    return `<div class="empty unboxed">没有找到「${escapeHtml(q)}」相关内容</div>`;
  }
  const rows = hits
    .map((hit) => buildResultRowHtml(hit, q, state.todayIso))
    .join('');
  return `<div class="col-head"><span>匹配 ${hits.length} 项</span></div>` +
    `<div class="rows">${rows}</div>`;
}

export function renderSearchView(state, query) {
  const q = String(query || '');
  return `<div class="foreground-stack">
    <div class="field search-field">
      <input id="global-search-input" type="search" name="globalSearch"
        aria-label="搜索日程与待办" placeholder="搜索标题、地点、备注或 #标签"
        enterkeyhint="search"
        value="${escapeHtml(q)}" autocomplete="off">
    </div>
    <div data-search-results>${renderSearchResultsHtml(state, q)}</div>
  </div>`;
}
