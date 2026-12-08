import {
  PDF_TEMPLATES,
  PRESET_LIST,
  THEME_LIST,
  escapeHtml,
  searchNotes
} from '../domain/blocks.js';
import { getNotesNativePlugin } from '../state/app-update.js';
import { ICONS } from './icons.js';

const ON_CLS = ' is-on';

export function resolveCloudBaseUrl(
  savedBaseUrl,
  locationLike = globalThis.location
) {
  if (savedBaseUrl || getNotesNativePlugin() || !locationLike) {
    return savedBaseUrl || '';
  }
  const isHttp =
    locationLike.protocol === 'http:' || locationLike.protocol === 'https:';
  return isHttp ? locationLike.origin : '';
}

export function renderSearchResults(store) {
  const matches = searchNotes(store.state.notes, store.ui.searchQuery);
  const rawIdx = store.ui.searchIndex || 0;
  const idx = Math.max(0, Math.min(rawIdx, matches.length - 1));
  const rows = matches
    .map((n, i) => {
      const cls = i === idx ? ' is-active' : '';
      const kind = n.kind === 'record' ? '日常' : (n.collection || 'Paper');
      const sub = n.summary || n.excerpt || '';
      return (
        `<button type="button" class="cmd-row${cls}" data-open-note="${escapeHtml(n.note_id)}">` +
        `<span class="cmd-kind">${escapeHtml(kind)}</span>` +
        `<span class="cmd-row-text"><strong>${escapeHtml(n.title)}</strong>` +
        `${sub ? `<small>${escapeHtml(sub).slice(0, 64)}</small>` : ''}</span></button>`
      );
    })
    .join('');
  return rows || '<p class="muted-note">无匹配文档</p>';
}

function optChip(isOn, attrs, label) {
  return (
    `<button type="button" class="chip-opt${isOn ? ON_CLS : ''}" ` +
    `aria-pressed="${Boolean(isOn)}" ${attrs}>${label}</button>`
  );
}

function renderSearchModal(store) {
  return `
<div class="modal-head"><strong>全局搜索与命令</strong><button type="button" class="icon-btn" data-close-overlay aria-label="关闭">${ICONS.close}</button></div>
<input id="global-search-input" class="modal-input" type="search" aria-label="全局搜索" value="${escapeHtml(store.ui.searchQuery)}" placeholder="搜标题、正文、画板摘要或标签...">
<div class="cmd-list">${renderSearchResults(store)}</div>`;
}

function prefAttr(key, value) {
  return `data-set-pref="${key}" data-pref-value="${value}"`;
}

function renderThemeModal(store) {
  const p = store.prefs;
  const themes = THEME_LIST.map((t) =>
    optChip(
      p.theme === t.id,
      prefAttr('theme', t.id),
      `<span class="swatch-dot" style="background:${t.swatch}"></span>${t.label}`
    )
  ).join('');
  const presets = PRESET_LIST.map((x) =>
    optChip(p.preset === x.id, prefAttr('preset', x.id), x.label)
  ).join('');
  const fonts =
    optChip(p.font === 'sans', prefAttr('font', 'sans'), '无衬线 Sans') +
    optChip(p.font === 'serif', prefAttr('font', 'serif'), '论文衬线 Serif');
  const sizes =
    optChip(p.size === 'sm', prefAttr('size', 'sm'), '小字 15px') +
    optChip(p.size === 'md', prefAttr('size', 'md'), '标准 16.5px') +
    optChip(p.size === 'lg', prefAttr('size', 'lg'), '大字 17.5px');
  const measures = [
    optChip(p.measure === 'narrow', prefAttr('measure', 'narrow'), '窄栏 62ch'),
    optChip(p.measure === 'paper', prefAttr('measure', 'paper'), '论文 标准'),
    optChip(
      p.measure === 'balanced',
      prefAttr('measure', 'balanced'),
      '平衡 舒适'
    ),
    optChip(p.measure === 'wide', prefAttr('measure', 'wide'), '宽栏 宽幅'),
    optChip(p.numbered, 'data-toggle-numbered', '章节自动编号'),
    optChip(p.showComments, 'data-toggle-comments', '页边批注栏'),
    optChip(p.sound !== false, 'data-toggle-sound', '纸墨质感音效')
  ].join('');
  return `
<div class="modal-head"><strong>阅读主题与论文排版</strong><button type="button" class="icon-btn" data-close-overlay aria-label="关闭">${ICONS.close}</button></div>
<div class="pref-group"><label>纸面色彩主题</label><div class="chip-grid">${themes}</div></div>
<div class="pref-group"><label>排版预设</label><div class="chip-grid">${presets}</div></div>
<div class="pref-group"><label>正文字体</label><div class="chip-grid">${fonts}</div></div>
<div class="pref-group"><label>正文字号</label><div class="chip-grid">${sizes}</div></div>
<div class="pref-group"><label>列宽与辅助显示</label><div class="chip-grid">${measures}</div></div>`;
}

function renderPdfModal(store) {
  const opts = PDF_TEMPLATES.map(
    (tpl) =>
      `<button type="button" class="pdf-tpl-card${store.prefs.pdfTemplate === tpl.id ? ON_CLS : ''}" aria-pressed="${store.prefs.pdfTemplate === tpl.id}" ${prefAttr('pdfTemplate', tpl.id)}><strong>${tpl.label}</strong><span>${tpl.desc}</span></button>`
  ).join('');
  return `
<div class="modal-head"><strong>多模板 PDF / 文档导出</strong><button type="button" class="icon-btn" data-close-overlay aria-label="关闭">${ICONS.close}</button></div>
<div class="pdf-grid">${opts}</div>
<div class="modal-foot">
  <button type="button" class="mini-btn" data-export-md>导出 Markdown</button>
  <button type="button" class="mini-btn" data-export-git>导出 Git 历史 JSON</button>
  <button type="button" class="primary-btn" data-trigger-print>按模板打印 / 存为 PDF</button>
</div>`;
}

function renderCloudModal(store) {
  const isNative = Boolean(getNotesNativePlugin());
  const curVer = escapeHtml(store.ui.installedApp?.versionName || '0.1.0');
  const upd = store.ui.appUpdate;
  const updBtn = upd
    ? `<button type="button" class="primary-btn" data-install-app-update>更新至 v${escapeHtml(upd.version_name)}</button>`
    : '';
  const updateRow = isNative
    ? `<div class="cloud-update-row"><span>应用版本 v${curVer}</span>` +
      `<div class="notes-update-actions">` +
      `<button type="button" class="mini-btn" data-check-app-update>检查更新</button>${updBtn}</div></div>`
    : '';
  return `
<div class="modal-head"><strong>连接 Pocket Cloud</strong><button type="button" class="icon-btn" data-close-overlay aria-label="关闭">${ICONS.close}</button></div>
<form id="cloud-connect-form" class="cloud-form">
  <label>服务地址<input name="baseUrl" type="url" value="${escapeHtml(resolveCloudBaseUrl(store.cloud.baseUrl))}" placeholder="https://pocket.example.com"></label>
  <label>Namespace<input name="namespace" type="text" value="${escapeHtml(store.cloud.namespace)}" placeholder="default"></label>
  <label>Token（可选）<input name="token" type="password" value="${escapeHtml(store.cloud.token)}" placeholder="pck_..."></label>
  ${updateRow}
  <div class="modal-foot">
    <button type="submit" class="primary-btn">保存并同步</button>
  </div>
</form>`;
}

export function renderModal(store) {
  const modal = store.ui.modal;
  if (!modal) {
    return '';
  }
  const map = {
    search: renderSearchModal,
    theme: renderThemeModal,
    pdf: renderPdfModal,
    cloud: renderCloudModal
  };
  const fn = map[modal];
  if (!fn) {
    return '';
  }
  return `
<div class="modal-backdrop no-print" data-close-backdrop>
  <div class="modal-card" role="dialog" aria-modal="true">
    ${fn(store)}
  </div>
</div>`;
}
