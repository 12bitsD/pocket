import { describeConnection } from '../domain/calendar-model.js';
import {
  escapeHtml,
  formatChineseDate
} from '../domain/date-time.js';
import {
  isTodoActive,
  isTodoRetreated,
  normalizeTodoTags,
  summarizeTodos
} from '../domain/todo-model.js';
import { buildIntervalBraille } from './underlay-braille.js';

export const PAGE_META = Object.freeze({
  agenda: Object.freeze(['今日', '/today', '新建']),
  month: Object.freeze(['月历', '/month', '新建']),
  todo: Object.freeze(['待办', '/todo', '']),
  settings: Object.freeze(['设置', '/config', '']),
  search: Object.freeze(['搜索', '/search', '']),
  components: Object.freeze(['组件画板', '/components', ''])
});

export const NAV_ITEMS = Object.freeze([
  Object.freeze(['agenda', '今日', 'd']),
  Object.freeze(['month', '月历', 'm']),
  Object.freeze(['todo', '待办', 't'])
]);

const SVG_ATTR = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"';

export const CHEVRON_LEFT_SVG = '<svg class="btn-icon" viewBox="0 0 24 24" ' +
  'aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" ' +
  'stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M14.5 6.5L9 12l5.5 5.5"/></svg>';

export const CHEVRON_RIGHT_SVG = '<svg class="btn-icon" viewBox="0 0 24 24" ' +
  'aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" ' +
  'stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M9.5 6.5L15 12l-5.5 5.5"/></svg>';

const NAV_ICONS = Object.freeze({
  agenda: `<svg ${SVG_ATTR}>` +
    '<circle class="nav-icon-wash" cx="12" cy="12" r="8.5" stroke="none"/>' +
    '<circle cx="12" cy="12" r="8.5"/>' +
    '<path d="M12 7.5V12l3 2"/>' +
    '<circle class="nav-icon-accent" cx="12" cy="12" r="1.3" ' +
    'stroke="none"/></svg>',
  month: `<svg ${SVG_ATTR}>` +
    '<path class="nav-icon-fill" stroke="none" ' +
    'd="M3.5 7.5A2.5 2.5 0 0 1 6 5h12a2.5 2.5 0 0 1 2.5 2.5V9.8h-17z"/>' +
    '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/>' +
    '<path d="M3.5 9.8h17M8 3.2v3M16 3.2v3"/>' +
    '<circle class="nav-icon-accent" cx="12" cy="14.9" r="1.55" ' +
    'stroke="none"/></svg>',
  todo: `<svg ${SVG_ATTR}>` +
    '<rect class="nav-icon-wash" x="4" y="4" width="16" height="16" rx="3" ' +
    'stroke="none"/>' +
    '<rect x="4" y="4" width="16" height="16" rx="3"/>' +
    '<path class="nav-icon-stroke-accent" d="M8.5 12.2l2.4 2.4 4.8-5"/>' +
    '</svg>'
});

export const MORE_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" ' +
  'aria-hidden="true"><circle cx="5" cy="12" r="1.7"/>' +
  '<circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';

function formatTopbarDateSub(todayIso) {
  return formatChineseDate(todayIso);
}

function buildConnectionStatus(state) {
  const qLen = (state.offlineQueue?.mutations?.length || 0) +
    (state.offlineQueue?.receipts?.length || 0);
  if (state.mode !== 'cloud' && qLen === 0) {
    return { statusText: '', statusDot: '' };
  }
  const conn = describeConnection(state);
  const attempt = Number(state.reconnectAttempt || 0);
  const retrying = state.connectionStatus === 'reconnecting' && attempt > 0;
  const baseLabel = retrying ? `重连中 · 第 ${attempt} 次` : conn.label;
  const qTag = qLen > 0 ? `待同步 ${qLen}` : '';
  const statusText = [baseLabel, qTag].filter(Boolean).join(' · ');
  return {
    statusText,
    statusDot: conn.dotClass
  };
}

export function buildTopbarMeta(state) {
  const page = state.page || 'agenda';
  const summary = state.todoSummary || summarizeTodos(state.todos);
  const monthSub = state.monthExpanded
    ? formatChineseDate(state.selectedDate)
    : `${state.viewYear}年${state.viewMonth + 1}月`;
  const subMap = {
    agenda: formatTopbarDateSub(state.selectedDate || state.todayIso),
    month: monthSub,
    todo: `${summary.openCount} 待办 · ${summary.cycleCount} 唤醒`,
    settings: '',
    search: '标题 / 地点 / #标签',
    components: '纸墨设计系统走查'
  };
  const [title] = PAGE_META[page] || PAGE_META.agenda;
  const subPages = ['settings', 'search', 'components'];
  return {
    title,
    sub: subMap[page] || '',
    showCreate: page === 'agenda' || page === 'month',
    showMore: !subPages.includes(page),
    ...buildConnectionStatus(state)
  };
}

function collectTodoTags(todos) {
  const tags = new Set();
  for (const item of todos || []) {
    for (const tag of normalizeTodoTags(item.tags)) {
      tags.add(tag);
    }
  }
  return [...tags];
}

function menuItem(label, attr, kbd = '') {
  const hint = kbd ? `<kbd>${kbd}</kbd>` : '';
  return '<button class="more-menu-item" type="button" role="menuitem" ' +
    `tabindex="-1" ${attr}><span>${label}</span>${hint}</button>`;
}

function countRetreatedTodos(state, prefs) {
  const tag = prefs?.todoTagFilter;
  return (state.todos || []).filter((t) => (
    isTodoRetreated(t) &&
    (!tag || normalizeTodoTags(t.tags).includes(tag))
  )).length;
}

function buildMorePageItems(state, prefs) {
  if (state.page === 'month') {
    const label = prefs?.monthExpanded ? '收起为周条' : '展开全月';
    return menuItem(label, 'data-toggle-month-mode') +
      menuItem('回到今天', 'data-month-today');
  }
  if (state.page !== 'todo') {
    return '';
  }
  const items = [menuItem('全部待办', 'data-filter-tag=""')];
  for (const tag of collectTodoTags(state.todos)) {
    const safe = escapeHtml(tag);
    items.push(menuItem(`#${safe}`, `data-filter-tag="${safe}"`));
  }
  const retreated = countRetreatedTodos(state, prefs);
  items.push(menuItem(`已完成或暂停 (${retreated})`, 'data-toggle-done'));
  return items.join('');
}

export function buildMoreMenuSignature(state, prefs) {
  return [
    state.page,
    state.theme,
    Boolean(prefs?.monthExpanded),
    prefs?.todoTagFilter || '',
    countRetreatedTodos(state, prefs),
    collectTodoTags(state.todos).join(',')
  ].join('|');
}

export function buildMoreMenuHtml(state, prefs) {
  const nextTheme = state.theme === 'black' ? 'white' : 'black';
  const themeLabel = nextTheme === 'black'
    ? '纸面主题：夜间炭纸'
    : '纸面主题：暖白纸';
  return menuItem('搜索日程与待办', 'data-open-search', '/') +
    menuItem(themeLabel, `data-set-theme="${nextTheme}"`, 'b') +
    buildMorePageItems(state, prefs) +
    menuItem('设置', 'data-open-settings', 'c');
}

function buildUnderlayEquations(state, focusDate, dayEvents) {
  const overlapCount = dayEvents.filter((e) => e.has_conflict).length;
  const eq1 = state.page === 'todo'
    ? 'route: Todo ↦ { ∅, @me ↦ alarm, @agent ↦ post }'
    : `w ≡ (d + ⌊13(m+1)/5⌋ + K) mod 7     date = ${escapeHtml(focusDate)}`;
  const summary = state.todoSummary || summarizeTodos(state.todos);
  let eq2 = `Iₖ = [sₖ, eₖ),  ∀i≠j: Iᵢ ∩ Iⱼ = ∅   (|I| = ${dayEvents.length})`;
  if (state.page === 'todo') {
    const open = summary.openCount;
    const cyc = summary.cycleCount;
    eq2 = `|todo| = ${open},  |cycle| = ${cyc}   ◆=@me  ●=@agent`;
  } else if (overlapCount > 0) {
    eq2 = `Iₖ = [sₖ, eₖ)   ⋂ Iₖ ≠ ∅ (${overlapCount} overlapping)`;
  }
  const eq2Cls = overlapCount > 0 && state.page !== 'todo' ? 'mark' : 'hi';
  return { eq1, eq2, eq2Cls };
}

function formatUnderlayLine(row, spec) {
  if (row === 30) {
    return '∶       +       ·       ≡       ·       +       ∶';
  }
  if (row === 31) {
    return `<span class="hi">${spec.eq1}</span>`;
  }
  if (row >= 32 && row <= 35) {
    return spec.bandLines[row - 32];
  }
  if (row === 36) {
    return '00h         06h         12h         18h        24h';
  }
  if (row === 37) {
    return `<span class="${spec.eq2Cls}">${spec.eq2}</span>`;
  }
  return '·       ∶       ∆       ·       ∈       ∶       ·';
}

export function buildAsciiUnderlayHtml(state) {
  const focusDate = state.page === 'month'
    ? state.selectedDate
    : state.todayIso;
  const pool = state.page === 'month' ? state.monthEvents : state.todayEvents;
  const dayEvents = pool.filter((e) => e.instance_date === focusDate);
  const timedTodos = state.todos.filter(
    (t) => isTodoActive(t) && t.assignee !== 'none' && t.time_hhmm
  );
  const bandLines = buildIntervalBraille(state.page, dayEvents, timedTodos);
  const eqSpec = buildUnderlayEquations(state, focusDate, dayEvents);
  const spec = { ...eqSpec, bandLines };
  const lines = [];
  for (let row = 30; row <= 38; row += 1) {
    lines.push(formatUnderlayLine(row, spec));
  }
  return lines.join('\n');
}

function sameUnderlaySnapshot(cached, next) {
  return Boolean(cached) &&
    cached.page === next.page &&
    cached.date === next.date &&
    cached.pool === next.pool &&
    cached.todos === next.todos;
}

export function syncUnderlayDom(doc, cache, state) {
  const canvas = doc.querySelector('#ascii-canvas');
  if (!canvas) {
    return;
  }
  const next = {
    page: state.page,
    date: state.page === 'month' ? state.selectedDate : state.todayIso,
    pool: state.page === 'month' ? state.monthEvents : state.todayEvents,
    todos: state.todos
  };
  if (!sameUnderlaySnapshot(cache.underlay, next)) {
    cache.underlay = next;
    canvas.innerHTML = buildAsciiUnderlayHtml(state);
  }
}

function syncNavButtonState(btn, page, originPage) {
  const id = btn.dataset.page;
  if (id === page) {
    btn.setAttribute('aria-current', 'page');
  } else {
    btn.removeAttribute('aria-current');
  }
  if (originPage && id === originPage && id !== page) {
    btn.setAttribute('data-origin-current', 'true');
  } else {
    btn.removeAttribute('data-origin-current');
  }
}

export function syncBottomNavDom(doc, cache, page, originPage = '') {
  const nav = doc.querySelector('#bottom-nav');
  const existing = nav?.querySelectorAll?.('[data-page]') || [];
  if (existing.length > 0) {
    if (cache.navPage === page && cache.navOrigin === originPage) {
      return;
    }
    cache.navPage = page;
    cache.navOrigin = originPage;
    for (const btn of existing) {
      syncNavButtonState(btn, page, originPage);
    }
    return;
  }
  cache.navPage = page;
  cache.navOrigin = originPage;
  nav.innerHTML = NAV_ITEMS.map(
    ([id, label, key]) => (
      `<button class="nav-item" type="button" data-page="${id}" ` +
      `aria-keyshortcuts="${key}" ` +
      `${page === id ? 'aria-current="page"' : ''}>` +
      `<span class="nav-icon" aria-hidden="true">${NAV_ICONS[id]}</span>` +
      `<span class="nav-label"><span>${label}</span>` +
      `<kbd>[${key}]</kbd></span></button>`
    )
  ).join('');
}
