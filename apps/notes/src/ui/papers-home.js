import { escapeHtml } from '../domain/blocks.js';
import {
  collectPaperFacets,
  filterPapers,
  formatPaperDate,
  paperExcerpt
} from '../domain/papers.js';
import { ICONS } from './icons.js';

const IS_ON = ' is-on';

function renderCollectionPills(facets, active) {
  const allCls = active ? 'chip-opt' : `chip-opt${IS_ON}`;
  const allBtn =
    `<button type="button" class="${allCls}" data-paper-collection="">` +
    `全部 <span class="chip-count">${facets.total}</span></button>`;
  const rest = facets.collections
    .map((c) => {
      const on = c.name === active ? IS_ON : '';
      return (
        `<button type="button" class="chip-opt${on}" ` +
        `data-paper-collection="${escapeHtml(c.name)}">` +
        `${escapeHtml(c.name)} <span class="chip-count">${c.count}</span>` +
        `</button>`
      );
    })
    .join('');
  return `<div class="papers-filter-row">${allBtn}${rest}</div>`;
}

function renderTagStrip(facets, activeTag) {
  if (facets.tags.length === 0) {
    return '';
  }
  const chips = facets.tags
    .map((t) => {
      const on = t.name === activeTag ? IS_ON : '';
      return (
        `<button type="button" class="paper-tag-chip${on}" ` +
        `data-paper-tag="${escapeHtml(t.name)}">` +
        `#${escapeHtml(t.name)} <span>${t.count}</span></button>`
      );
    })
    .join('');
  return `<div class="papers-tag-row" aria-label="标签筛选">${chips}</div>`;
}

function renderPaperCard(note, todayIso, viewMode) {
  const nid = escapeHtml(note.note_id);
  const tags = (note.tags || [])
    .map(
      (t) =>
        `<button type="button" class="paper-card-tag" ` +
        `data-paper-tag="${escapeHtml(t.name)}">#${escapeHtml(t)}</button>`
    )
    .join('');
  const col = escapeHtml(note.collection || '未分组');
  const date = escapeHtml(formatPaperDate(note.updated_at, todayIso));
  const count = note.block_count ?? (note.blocks || []).length;
  const openProp = (note._openProposals || 0) > 0;
  const badge = openProp
    ? '<span class="paper-review-dot" title="有待审提案"></span>'
    : '';
  return (
    `<article class="paper-card${viewMode === 'list' ? ' is-list' : ''}">` +
    `<button type="button" class="paper-card-open" data-open-note="${nid}">` +
    `<div class="paper-card-kicker"><span>${col}</span><span>${date}</span></div>` +
    `<h2 class="paper-card-title">${badge}${escapeHtml(note.title || '无标题 Paper')}</h2>` +
    `<p class="paper-card-excerpt">${escapeHtml(paperExcerpt(note))}</p>` +
    `</button>` +
    `<footer class="paper-card-foot">` +
    `<div class="paper-card-tags">${tags}</div>` +
    `<span class="paper-card-blocks">${count} 块</span></footer></article>`
  );
}

export function renderPapersHome(store) {
  const facets = collectPaperFacets(store.state.notes);
  const filter = store.ui.paperFilter;
  const papers = filterPapers(store.state.notes, filter);
  const today = store.state.today || '';
  const activeFilter = filter.tag || filter.collection;
  const clearBtn = activeFilter
    ? '<button type="button" class="mini-btn" data-clear-paper-filter>清除筛选</button>'
    : '';
  const cards = papers
    .map((n) => renderPaperCard(n, today, filter.view))
    .join('');
  const empty =
    '<div class="papers-empty"><p>没有匹配的 Paper。</p>' +
    '<button type="button" class="mini-btn" data-new-doc>新建一篇 Paper</button></div>';
  const listCls = filter.view === 'list' ? IS_ON : '';
  const gridCls = filter.view !== 'list' ? IS_ON : '';
  return (
    `<section class="papers-home" aria-label="Papers 收集库">` +
    `<div class="papers-hero"><div>` +
    `<h1 class="papers-title">Papers</h1>` +
    `<p class="papers-sub">共 ${facets.total} 篇 · 按合集与标签沉淀你的研究与写作</p>` +
    `</div><div class="papers-tools">` +
    `<label class="papers-search">${ICONS.search}` +
    `<input type="search" id="papers-filter-input" placeholder="筛选标题、正文或 #标签…" ` +
    `value="${escapeHtml(filter.query)}" aria-label="筛选 Papers"></label>` +
    `<select class="papers-sort" data-paper-sort aria-label="排序方式">` +
    `<option value="recent"${filter.sort === 'recent' ? ' selected' : ''}>最近更新</option>` +
    `<option value="title"${filter.sort === 'title' ? ' selected' : ''}>按标题</option>` +
    `</select>` +
    `<div class="papers-view-toggle">` +
    `<button type="button" class="icon-btn${gridCls}" data-paper-view="grid" aria-label="卡片视图" aria-pressed="${filter.view !== 'list'}">${ICONS.grid}</button>` +
    `<button type="button" class="icon-btn${listCls}" data-paper-view="list" aria-label="列表视图" aria-pressed="${filter.view === 'list'}">${ICONS.list}</button>` +
    `</div></div></div>` +
    `${renderCollectionPills(facets, filter.collection)}` +
    `${renderTagStrip(facets, filter.tag)}` +
    `<div class="papers-result-bar"><span>${papers.length} 篇 Paper</span>${clearBtn}</div>` +
    `<div class="papers-grid${filter.view === 'list' ? ' is-list' : ''}">${cards || empty}</div>` +
    `</section>`
  );
}
