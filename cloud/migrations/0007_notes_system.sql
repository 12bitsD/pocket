-- Pocket Notes system: Git-style versioned block documents, content-addressed
-- blobs, review proposals, threaded margin comments, fine-grained ACL, local
-- media assets, and cross-app entity links (all namespace-scoped).

CREATE TABLE notes (
    namespace TEXT NOT NULL DEFAULT 'default',
    note_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'doc'
        CHECK (kind IN ('record', 'doc')),
    slug TEXT NULL,
    title TEXT NOT NULL DEFAULT '',
    anchor_date DATE NULL,
    collection TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    summary TEXT NOT NULL DEFAULT '',
    head_commit_id TEXT NULL,
    write_policy TEXT NOT NULL DEFAULT 'direct'
        CHECK (write_policy IN ('direct', 'review', 'locked')),
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    search_text TEXT NOT NULL DEFAULT '',
    revision BIGINT NOT NULL DEFAULT 1,
    deleted_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, note_id),
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
    CHECK (
        (kind = 'record' AND anchor_date IS NOT NULL)
        OR (kind = 'doc')
    )
);

CREATE UNIQUE INDEX idx_notes_ns_record_date
    ON notes (namespace, anchor_date)
    WHERE kind = 'record' AND deleted_at IS NULL;

CREATE UNIQUE INDEX idx_notes_ns_slug
    ON notes (namespace, slug)
    WHERE slug IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX idx_notes_ns_list
    ON notes (namespace, kind, pinned DESC, updated_at DESC, note_id ASC)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_notes_ns_collection
    ON notes (namespace, collection)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_notes_ns_tags
    ON notes USING GIN (tags)
    WHERE deleted_at IS NULL;

CREATE TABLE note_blobs (
    namespace TEXT NOT NULL DEFAULT 'default',
    blob_hash TEXT NOT NULL,
    kind TEXT NOT NULL
        CHECK (kind IN ('html', 'whiteboard', 'diagram', 'block_payload')),
    content TEXT NOT NULL,
    byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, blob_hash),
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$')
);

CREATE TABLE note_commits (
    namespace TEXT NOT NULL DEFAULT 'default',
    commit_id TEXT NOT NULL,
    note_id TEXT NOT NULL,
    parent_commit_id TEXT NULL,
    author TEXT NOT NULL DEFAULT 'me',
    source TEXT NOT NULL DEFAULT 'local'
        CHECK (source IN ('local', 'web', 'agent')),
    message TEXT NOT NULL DEFAULT '',
    milestone_tag TEXT NULL,
    blocks_tree JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, commit_id),
    FOREIGN KEY (namespace, note_id)
        REFERENCES notes (namespace, note_id) ON DELETE CASCADE,
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$')
);

CREATE INDEX idx_note_commits_ns_note
    ON note_commits (namespace, note_id, created_at DESC, commit_id DESC);

CREATE TABLE note_proposals (
    namespace TEXT NOT NULL DEFAULT 'default',
    proposal_id TEXT NOT NULL,
    note_id TEXT NOT NULL,
    base_commit_id TEXT NULL,
    author TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    ops JSONB NOT NULL DEFAULT '[]'::jsonb,
    preview_tree JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'merged', 'discarded', 'superseded')),
    comment_id TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ NULL,
    PRIMARY KEY (namespace, proposal_id),
    FOREIGN KEY (namespace, note_id)
        REFERENCES notes (namespace, note_id) ON DELETE CASCADE,
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$')
);

CREATE INDEX idx_note_proposals_ns_note
    ON note_proposals (namespace, note_id, status, created_at DESC);

CREATE TABLE note_comments (
    namespace TEXT NOT NULL DEFAULT 'default',
    comment_id TEXT NOT NULL,
    note_id TEXT NOT NULL,
    parent_comment_id TEXT NULL,
    anchor_kind TEXT NOT NULL DEFAULT 'doc'
        CHECK (anchor_kind IN ('doc', 'block', 'range')),
    block_id TEXT NULL,
    commit_id TEXT NULL,
    quote_exact TEXT NOT NULL DEFAULT '',
    quote_prefix TEXT NOT NULL DEFAULT '',
    quote_suffix TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT 'me',
    body TEXT NOT NULL,
    mentions TEXT[] NOT NULL DEFAULT '{}',
    delivery_id TEXT NULL,
    proposal_id TEXT NULL,
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'resolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, comment_id),
    FOREIGN KEY (namespace, note_id)
        REFERENCES notes (namespace, note_id) ON DELETE CASCADE,
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$')
);

CREATE INDEX idx_note_comments_ns_note
    ON note_comments (namespace, note_id, status, created_at ASC);

CREATE INDEX idx_note_comments_ns_open
    ON note_comments (namespace, status, created_at DESC);

CREATE INDEX idx_note_comments_ns_parent
    ON note_comments (namespace, parent_comment_id)
    WHERE parent_comment_id IS NOT NULL;

CREATE TABLE note_acl (
    namespace TEXT NOT NULL DEFAULT 'default',
    acl_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    scope_kind TEXT NOT NULL
        CHECK (scope_kind IN ('all', 'collection', 'tag', 'note')),
    scope_value TEXT NOT NULL DEFAULT '',
    permission TEXT NOT NULL
        CHECK (permission IN ('read', 'append', 'propose', 'write')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, acl_id),
    UNIQUE (namespace, agent_id, scope_kind, scope_value),
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$')
);

CREATE INDEX idx_note_acl_ns_agent
    ON note_acl (namespace, agent_id);

CREATE TABLE note_assets (
    namespace TEXT NOT NULL DEFAULT 'default',
    asset_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'audio', 'file')),
    mime_type TEXT NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    sha256 TEXT NOT NULL,
    byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
    storage_path TEXT NOT NULL,
    transcript TEXT NULL,
    transcript_status TEXT NOT NULL DEFAULT 'none'
        CHECK (transcript_status IN ('none', 'pending', 'done', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, asset_id),
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$')
);

CREATE INDEX idx_note_assets_ns_sha
    ON note_assets (namespace, sha256);

CREATE INDEX idx_note_assets_ns_pending
    ON note_assets (namespace, created_at DESC)
    WHERE transcript_status = 'pending';

CREATE TABLE entity_links (
    namespace TEXT NOT NULL DEFAULT 'default',
    src_kind TEXT NOT NULL
        CHECK (src_kind IN ('note', 'event', 'todo', 'delivery')),
    src_id TEXT NOT NULL,
    dst_kind TEXT NOT NULL
        CHECK (dst_kind IN ('note', 'event', 'todo', 'delivery')),
    dst_id TEXT NOT NULL,
    relation TEXT NOT NULL DEFAULT 'related',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (namespace, src_kind, src_id, dst_kind, dst_id, relation),
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
    CHECK (NOT (src_kind = dst_kind AND src_id = dst_id))
);

CREATE INDEX idx_entity_links_ns_dst
    ON entity_links (namespace, dst_kind, dst_id);

ALTER TABLE sync_log
    DROP CONSTRAINT IF EXISTS sync_log_entity_type_check;

ALTER TABLE sync_log
    ADD CONSTRAINT sync_log_entity_type_check
    CHECK (entity_type IN (
        'event', 'todo', 'note', 'note_proposal', 'note_comment'
    ));
