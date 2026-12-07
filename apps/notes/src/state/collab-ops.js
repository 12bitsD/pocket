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

function attachCommentReplies(roots, byId, flatComments) {
  for (const raw of flatComments || []) {
    if (!raw.parent_comment_id) {
      continue;
    }
    const parent = byId.get(raw.parent_comment_id);
    if (!parent) {
      roots.push({ ...raw, replies: [] });
      continue;
    }
    parent.replies.push(raw);
    if (raw.proposal_id && !parent.proposal_id) {
      parent.proposal_id = raw.proposal_id;
    }
  }
}

export function groupFlatComments(flatComments) {
  const roots = [];
  const byId = new Map();
  for (const raw of flatComments || []) {
    if (!raw.parent_comment_id) {
      const node = { ...raw, replies: [...(raw.replies || [])] };
      roots.push(node);
      byId.set(node.comment_id, node);
    }
  }
  attachCommentReplies(roots, byId, flatComments);
  return roots;
}

export function mergeProposalsById(existing, incoming) {
  const map = new Map((existing || []).map((p) => [p.proposal_id, p]));
  for (const prop of incoming || []) {
    map.set(prop.proposal_id, prop);
  }
  return [...map.values()];
}

export function buildNewDoc(title, collection = '', initialBlocks = null) {
  const nowIso = new Date().toISOString();
  const noteId = uid('doc');
  const headId = uid('cmt');
  const initBlocks =
    Array.isArray(initialBlocks) && initialBlocks.length > 0
      ? structuredClone(initialBlocks)
      : [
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

export const PRESET_DEFAULTS = Object.freeze({
  paper: { font: 'serif', size: 'md', measure: 'paper' },
  editorial: { font: 'sans', size: 'lg', measure: 'balanced' },
  compact: { font: 'sans', size: 'sm', measure: 'wide' }
});

export function mergeSyncedNotes(localNotes, remoteNotes) {
  const remoteMap = new Map(remoteNotes.map((n) => [n.note_id, n]));
  const merged = [...remoteNotes];
  for (const local of localNotes || []) {
    if (!remoteMap.has(local.note_id) && local._localOnly) {
      merged.push(local);
    }
  }
  return merged;
}

export function buildCommitRecord(note, message, author = 'me') {
  const commitId = uid('cmt');
  const nowIso = new Date().toISOString();
  return {
    commit_id: commitId,
    parent_commit_id: note.head_commit_id || null,
    author,
    source: author.startsWith('@') ? 'agent' : 'web',
    message,
    created_at: nowIso,
    blocks: structuredClone(note.blocks)
  };
}

export function createInitialUiState() {
  return {
    editingBlockId: null,
    commentBlockId: null,
    drawer: null,
    modal: null,
    searchQuery: '',
    diffCommitId: null,
    rawBlockIds: new Set(),
    fullscreenBlockId: null,
    toast: null
  };
}

export function createInitialCloudState(saved = {}) {
  return {
    baseUrl: '',
    namespace: 'default',
    token: '',
    status: 'local',
    ...saved
  };
}

export function buildQueueEntry(method, params, meta = null) {
  return {
    requestId: uid('req'),
    method,
    params,
    meta,
    queuedAt: Date.now()
  };
}

export function findOpenProposalTarget(state, proposalId) {
  const prop = (state.proposals || []).find(
    (p) => p.proposal_id === proposalId && p.status === 'open'
  );
  const note = prop
    ? state.notes.find((n) => n.note_id === prop.note_id)
    : null;
  return prop && note ? { prop, note } : null;
}

export function buildCommentAddPayload(cmt) {
  return {
    ref: cmt.note_id,
    block_id: cmt.block_id,
    quote: cmt.quote_exact,
    body: cmt.body
  };
}

export function buildExtractedDocPlan(blk) {
  const title = String(blk.text || '提炼文档').slice(0, 28);
  const init = [
    { id: uid('blk'), kind: 'paragraph', width: 'body', text: blk.text }
  ];
  return { title, collection: '从记录提炼', init };
}

export function withAppendedCommit(note, message, author = 'me', limit = 30) {
  const commit = buildCommitRecord(note, message, author);
  return {
    commit,
    note: {
      ...note,
      commits: [...(note.commits || []), commit].slice(-limit),
      head_commit_id: commit.commit_id,
      updated_at: commit.created_at
    }
  };
}

export function applyProposalToState(state, proposalId) {
  const found = findOpenProposalTarget(state, proposalId);
  if (!found) {
    return null;
  }
  const { prop, note } = found;
  const nextBlocks = prop.preview_blocks || prop.preview_tree;
  if (Array.isArray(nextBlocks)) {
    note.blocks = structuredClone(nextBlocks);
  }
  prop.status = 'merged';
  state.activeNoteId = note.note_id;
  state.space = note.kind;
  return { prop, note };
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
