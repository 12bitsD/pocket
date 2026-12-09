import { closeMoreMenu } from './extra-handlers.js';
import { buildQuickCardModel } from './quick-card-draft.js';

export function parseItemKey(rawKey) {
  const raw = String(rawKey || '');
  const colon = raw.indexOf(':');
  const kind = colon >= 0 ? raw.slice(0, colon) : '';
  const rest = colon >= 0 ? raw.slice(colon + 1) : raw;
  const match = /^(.*)@(\d{4}-\d{2}-\d{2})$/.exec(rest);
  if (match) {
    return { kind, id: match[1], date: match[2] };
  }
  return { kind, id: rest, date: '' };
}

function scrollExpandedIntoView(ui, id) {
  const { id: baseId } = parseItemKey(`event:${id}`);
  const raf = ui.doc?.defaultView?.requestAnimationFrame ||
    ((fn) => setTimeout(fn, 0));
  raf(() => {
    const panels = ui.doc?.querySelectorAll?.('[data-detail-id]') || [];
    const detail = [...panels].find(
      (el) => el.getAttribute('data-detail-id') === baseId
    );
    detail?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  });
}

export function switchPageExpansion(ui, nextPage) {
  const memory = ui.expandedByPage || (ui.expandedByPage = {});
  const curPage = ui.store.getState().page || 'agenda';
  memory[curPage] = ui.expandedItemKey || '';
  ui.expandedItemKey = memory[nextPage] || '';
}

export function toggleItemExpansion(ui, kind, id) {
  closeMoreMenu(ui);
  const key = `${kind}:${id}`;
  const collapsing = ui.expandedItemKey === key;
  ui.expandedItemKey = collapsing ? '' : key;
  const page = ui.store.getState().page || 'agenda';
  const memory = ui.expandedByPage || (ui.expandedByPage = {});
  memory[page] = ui.expandedItemKey;
  if (collapsing) {
    ui.returnFocusItemKey = key;
  }
  ui.inlineEdit = null;
  ui.pendingConfirm = null;
  ui.render();
  if (ui.expandedItemKey) {
    scrollExpandedIntoView(ui, id);
  }
}

export function openQuickCardScoped(ui, kind, id, scopeOpts) {
  closeMoreMenu(ui);
  ui.quickCardReturnFocus = ui.doc?.activeElement || null;
  const card = buildQuickCardModel(ui.store.getState(), kind, id);
  if (scopeOpts.instance_date) {
    card.draft.date = scopeOpts.instance_date;
  }
  card.scope = scopeOpts.scope;
  card.instanceDate = scopeOpts.instance_date;
  ui.quickCard = card;
  ui.render?.();
  ui.syncQuickCard?.();
}
