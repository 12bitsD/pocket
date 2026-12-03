-- Multi-namespace isolation: every account-data table is scoped by namespace.
-- Server-global data (tokens, pairing_codes, app releases) stays global.

ALTER TABLE events
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE todos
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE agents
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE sync_log
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE deliveries
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE idempotency
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE external_calendar_bindings
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';
ALTER TABLE oauth_states
    ADD COLUMN namespace TEXT NOT NULL DEFAULT 'default';

ALTER TABLE events
    ADD CONSTRAINT events_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE todos
    ADD CONSTRAINT todos_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE agents
    ADD CONSTRAINT agents_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE sync_log
    ADD CONSTRAINT sync_log_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE deliveries
    ADD CONSTRAINT deliveries_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE idempotency
    ADD CONSTRAINT idempotency_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE external_calendar_bindings
    ADD CONSTRAINT bindings_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
ALTER TABLE oauth_states
    ADD CONSTRAINT oauth_states_namespace_format
    CHECK (namespace ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
-- return_to is no longer read anywhere; drop it from deployed databases.
ALTER TABLE oauth_states DROP COLUMN IF EXISTS return_to;

-- Deliveries keep their globally unique delivery_id but must point at the
-- todo/agent inside the same namespace. Drop the old FKs first so the
-- referenced primary keys can be rebuilt below.
ALTER TABLE deliveries DROP CONSTRAINT deliveries_todo_id_fkey;
ALTER TABLE deliveries DROP CONSTRAINT deliveries_agent_id_fkey;
ALTER TABLE deliveries DROP CONSTRAINT deliveries_todo_id_scheduled_for_key;

-- Composite primary keys: same entity id may exist in several namespaces.
ALTER TABLE events DROP CONSTRAINT events_pkey;
ALTER TABLE events ADD PRIMARY KEY (namespace, event_id);
ALTER TABLE todos DROP CONSTRAINT todos_pkey;
ALTER TABLE todos ADD PRIMARY KEY (namespace, todo_id);
ALTER TABLE agents DROP CONSTRAINT agents_pkey;
ALTER TABLE agents ADD PRIMARY KEY (namespace, agent_id);
ALTER TABLE idempotency DROP CONSTRAINT idempotency_pkey;
ALTER TABLE idempotency ADD PRIMARY KEY (namespace, method, request_id);
ALTER TABLE external_calendar_bindings
    DROP CONSTRAINT external_calendar_bindings_pkey;
ALTER TABLE external_calendar_bindings
    ADD PRIMARY KEY (namespace, provider);

ALTER TABLE deliveries
    ADD CONSTRAINT deliveries_todo_fk
    FOREIGN KEY (namespace, todo_id)
    REFERENCES todos (namespace, todo_id) ON DELETE CASCADE;
ALTER TABLE deliveries
    ADD CONSTRAINT deliveries_agent_fk
    FOREIGN KEY (namespace, agent_id)
    REFERENCES agents (namespace, agent_id);
ALTER TABLE deliveries
    ADD CONSTRAINT deliveries_todo_schedule_key
    UNIQUE (namespace, todo_id, scheduled_for);

-- External calendar identity is unique per namespace, not globally.
DROP INDEX idx_events_external_uid;
CREATE UNIQUE INDEX idx_events_external_uid
    ON events (namespace, external_provider, external_event_id)
    WHERE external_provider IS NOT NULL AND external_event_id IS NOT NULL;

-- Namespace-leading indexes for scoped reads.
CREATE INDEX idx_events_ns_window
    ON events (namespace, event_date ASC, start_hhmm ASC, event_id ASC)
    WHERE deleted_at IS NULL;
CREATE INDEX idx_todos_ns_list
    ON todos (namespace, done ASC, updated_at DESC, todo_id ASC)
    WHERE deleted_at IS NULL;
CREATE INDEX idx_todos_ns_me_queued_once
    ON todos (namespace, once_date ASC, time_hhmm ASC)
    INCLUDE (todo_id, timezone, revision)
    WHERE assignee = '@me'
      AND schedule_kind = 'once'
      AND done = FALSE
      AND enabled = TRUE
      AND alarm_status = 'QUEUED'
      AND deleted_at IS NULL;
CREATE INDEX idx_sync_log_ns_seq
    ON sync_log (namespace, seq);
CREATE INDEX idx_deliveries_ns_todo_latest
    ON deliveries (
        namespace ASC,
        todo_id ASC,
        created_at DESC,
        scheduled_for DESC,
        delivery_id DESC
    )
    INCLUDE (status, result_summary, completed_at);
CREATE INDEX idx_bindings_ns_enabled
    ON external_calendar_bindings (namespace)
    WHERE enabled = TRUE;

-- The namespace-leading indexes above subsume these pre-namespace global
-- indexes; every business read/write is namespace-scoped now, so keeping
-- them only adds write amplification. Scheduler global scans rely on the
-- next_fire_at / next_attempt_at indexes from 0002.
DROP INDEX IF EXISTS idx_events_active_window;
DROP INDEX IF EXISTS idx_events_active_repeating;
DROP INDEX IF EXISTS idx_todos_active_list;
DROP INDEX IF EXISTS idx_todos_me_queued_once;
DROP INDEX IF EXISTS idx_deliveries_todo_latest;
