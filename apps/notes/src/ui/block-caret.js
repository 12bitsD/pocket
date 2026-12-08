export function autoResizeTextarea(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(34, ta.scrollHeight + 2)}px`;
}

export function focusBlockAt(store, blockId, offset = 0) {
  store.ui.editingBlockId = blockId;
  store.ui.caretTarget = { blockId, offset };
  store.emitUi();
}

export function insertParagraphAfter(store, noteId, afterId) {
  return store.insertBlockAfter(
    noteId, afterId, { kind: 'paragraph', text: '' }, '继续写作'
  );
}
