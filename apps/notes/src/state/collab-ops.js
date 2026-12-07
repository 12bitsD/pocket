import { uid } from '../domain/blocks.js';

export function buildCommentRecord({
  noteId,
  blockId = null,
  quote = '',
  body,
  author = 'me'
}) {
  const clean = String(body ?? '').trim();
  if (!clean) {
    return null;
  }
  let anchorKind = 'doc';
  if (quote) {
    anchorKind = 'range';
  } else if (blockId) {
    anchorKind = 'block';
  }
  return {
    comment_id: uid('cmt'),
    note_id: noteId,
    anchor_kind: anchorKind,
    block_id: blockId,
    quote_exact: quote,
    author,
    body: clean,
    status: 'open',
    proposal_id: null,
    replies: [],
    created_at: new Date().toISOString()
  };
}

export function buildReplyRecord(body, author = 'me') {
  const clean = String(body ?? '').trim();
  if (!clean) {
    return null;
  }
  return {
    comment_id: uid('rep'),
    author,
    body: clean,
    created_at: new Date().toISOString()
  };
}

export function buildNewDoc(title, collection = '') {
  const nowIso = new Date().toISOString();
  const noteId = uid('doc');
  const headId = uid('cmt');
  const initBlocks = [
    {
      id: uid('blk'),
      kind: 'paragraph',
      width: 'body',
      text: '在这里开始写作，支持 Markdown 实时渲染、`$公式$`、HTML 交互画板与自由白板。',
      props: {}
    }
  ];
  return {
    note_id: noteId,
    kind: 'doc',
    slug: null,
    title: title.trim() || '未命名文档',
    anchor_date: null,
    collection,
    tags: [],
    summary: '',
    write_policy: 'direct',
    pinned: false,
    head_commit_id: headId,
    updated_at: nowIso,
    blocks: initBlocks,
    commits: [
      {
        commit_id: headId,
        parent_commit_id: null,
        author: 'me',
        source: 'web',
        message: '创建文档',
        created_at: nowIso,
        blocks: structuredClone(initBlocks)
      }
    ]
  };
}

export function buildExtractedRef(created) {
  return {
    id: uid('blk'),
    kind: 'pocket_ref',
    width: 'body',
    text: `关联文档 · ${created.title}`,
    props: {
      entity_kind: 'note',
      entity_id: created.note_id,
      meta: '已提炼至文库'
    }
  };
}
