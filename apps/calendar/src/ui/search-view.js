import { escapeHtml } from '../domain/date-time.js';
import { searchScheduleItems } from '../domain/schedule-tools.js';

function buildResultRowHtml(hit) {
  const kindLabel = hit.kind === 'event' ? '日程' : '待办';
  const gotoVal = `${hit.kind}:${hit.id}:${hit.dateIso}`;
  return `<div class="row compact">
    <button class="row-ultra-btn" type="button"
      data-search-goto="${escapeHtml(gotoVal)}">
      <span class="row-time">${escapeHtml(hit.dateIso.slice(5) || kindLabel)}</span>
      <span class="row-main">
        <span class="row-title">${escapeHtml(hit.title)}</span>
        <span class="row-meta">${escapeHtml(kindLabel)} · ` +
        `${escapeHtml(hit.meta)}</span>
      </span>
    </button>
  </div>`;
}

export function renderSearchResultsHtml(state, query) {
  const q = String(query || '');
  const hits = searchScheduleItems(state, q);
  if (!q.trim()) {
    return '<div class="empty unboxed">输入标题、地点或 #标签 快速定位</div>';
  }
  if (hits.length === 0) {
    return `<div class="empty unboxed">没有找到「${escapeHtml(q)}」相关内容</div>`;
  }
  const rows = hits.map(buildResultRowHtml).join('');
  return `<div class="col-head"><span>匹配 ${hits.length} 项</span></div>` +
    `<div class="rows">${rows}</div>`;
}

export function renderSearchView(state, query) {
  const q = String(query || '');
  return `<div class="foreground-stack">
    <div class="field search-field">
      <input id="global-search-input" type="search" name="globalSearch"
        aria-label="搜索日程与待办" placeholder="搜索日程、待办、地点或 #标签"
        value="${escapeHtml(q)}" autocomplete="off">
    </div>
    <div data-search-results>${renderSearchResultsHtml(state, q)}</div>
  </div>`;
}
