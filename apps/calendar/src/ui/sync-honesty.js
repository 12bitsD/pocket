import { escapeHtml, pad2 } from '../domain/date-time.js';
import { findQueuedMutation } from '../state/offline-queue.js';

function formatStampHhmm(raw) {
  if (!raw) {
    return '';
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) {
    return '';
  }
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

export function describeSnapshotFreshness(state) {
  if (state.mode !== 'cloud' || state.connectionStatus !== 'offline') {
    return '';
  }
  if ((state.masterEvents?.length || 0) === 0) {
    return '离线且暂无缓存数据';
  }
  const hhmm = formatStampHhmm(state.lastSyncedAt);
  return hhmm ? `离线快照 · 更新于 ${hhmm}` : '离线快照';
}

const ACTION_LABELS = Object.freeze({
  'event.set': '日程',
  'event.delete': '日程',
  'todo.set': '待办',
  'todo.delete': '待办'
});

function resolveMutationVerb(entry) {
  if (entry.method.endsWith('.delete')) {
    return '删除';
  }
  return entry.createdOffline ? '新建' : '修改';
}

function describeMutationLine(entry) {
  const entity = ACTION_LABELS[entry.method] || '变更';
  const verb = resolveMutationVerb(entry);
  const raw = entry.snapshot?.title || entry.snapshot?.text ||
    entry.params?.title || entry.params?.text || entry.entityId || '';
  return `${verb}${entity}「${String(raw)}」`;
}

export function describeQueuedMutations(state) {
  const mutations = state.offlineQueue?.mutations || [];
  const receipts = state.offlineQueue?.receipts || [];
  return {
    count: mutations.length + receipts.length,
    lines: [
      ...mutations.map(describeMutationLine),
      ...receipts.map((r) => `上报响铃回执（${r.status || '已处理'}）`)
    ]
  };
}

export function isItemQueued(state, kind, id) {
  return Boolean(findQueuedMutation(state.offlineQueue, kind, id));
}

export function buildPendingQueueDialogHtml(state) {
  const info = describeQueuedMutations(state);
  const mutations = state.offlineQueue?.mutations || [];
  const rows = mutations.map((entry) => {
    const key = `${entry.entityType}:${entry.entityId}`;
    return `<li class="pending-item"><span>${escapeHtml(describeMutationLine(entry))}</span>` +
      `<button class="cmd-quiet mini danger" type="button" ` +
      `data-drop-queued="${escapeHtml(key)}" ` +
      `aria-label="移除此项待同步更改">移除</button></li>`;
  }).join('');
  const receiptRows = (state.offlineQueue?.receipts || []).map((r) => (
    `<li class="pending-item"><span>上报响铃回执（${escapeHtml(r.status || '已处理')}）</span></li>`
  )).join('');
  return `<p class="row-meta">恢复联网后将自动按序重放 ${info.count} 项更改：</p>` +
    `<ul class="pending-list">${rows}${receiptRows}</ul>`;
}
