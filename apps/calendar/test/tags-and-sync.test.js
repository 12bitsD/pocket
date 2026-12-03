import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cleanInlineTokens,
  parseInlineTags
} from '../src/domain/todo-model.js';
import { createAppStore } from '../src/state/app-store.js';
import {
  buildQuickCardHtml,
  openQuickCard
} from '../src/ui/quick-card.js';
import { renderSettingsView } from '../src/ui/settings-view.js';
import { renderTodoView } from '../src/ui/todo-view.js';

test('parses inline #tags, stacks todo decks, and edits tags', async () => {
  assert.deepEqual(parseInlineTags('买咖啡 #生活 #个人'), ['生活', '个人']);
  assert.equal(cleanInlineTokens('买咖啡 #生活 @me 08:30', []), '买咖啡');

  const store = createAppStore({
    clock: () => new Date(2026, 10, 27, 9, 0, 0)
  });
  const saved = await store.saveTodo({
    text: '准备周会材料',
    assignee: 'none',
    tags: ['工作', '项目']
  });
  assert.deepEqual(saved.tags, ['工作', '项目']);

  const html = renderTodoView(store.getState());
  assert.ok(html.includes('data-filter-tag="工作"'));
  const filtered = renderTodoView(
    store.getState(), null, { todoTagFilter: '工作' }
  );
  assert.ok(filtered.includes('准备周会材料'));
  assert.equal(filtered.includes('早起晨间洗漱与出发准备'), false);

  const quickCardUi = {
    store,
    doc: { querySelector: () => null },
    quickCard: null,
    render: () => {}
  };
  openQuickCard(quickCardUi, 'todo', saved.todo_id);
  const editHtml = buildQuickCardHtml(quickCardUi);
  assert.ok(editHtml.includes('id="qc-tags"'));
  assert.ok(editHtml.includes('value="工作 项目"'));
  store.destroy();
});

test('renders cloud link form and Feishu sync entry', () => {
  const store = createAppStore({
    isNativeAndroid: true,
    clock: () => new Date(2026, 10, 27, 9, 0, 0)
  });
  const html = renderSettingsView(store.getState());
  assert.ok(html.includes('data-fold-id="cloud"'));
  assert.ok(html.includes('data-fold-id="sync"'));
  assert.ok(html.includes('id="cloud-link-form"'));
  assert.ok(html.includes('Namespace 即访问凭据'));
  assert.ok(!html.includes('data-scan-pair-qr'));
  assert.ok(!html.includes('data-mint-web-token'));
  assert.ok(html.includes('data-feishu-connect'));
  assert.ok(html.includes('关联手机本地日历'));
  store.destroy();
});
