CREATE INDEX IF NOT EXISTS idx_notes_ns_recent
    ON notes (namespace, pinned DESC, updated_at DESC, note_id ASC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_note_proposals_ns_status
    ON note_proposals (namespace, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_entity_links_ns_src
    ON entity_links (namespace, src_kind, src_id);
