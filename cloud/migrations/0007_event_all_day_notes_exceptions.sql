-- All-day events, event notes, and recurrence scopes/exceptions.
-- Existing rows keep their timed window and revision untouched.

ALTER TABLE events
    ADD COLUMN IF NOT EXISTS all_day BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS repeat_until DATE NULL,
    ADD COLUMN IF NOT EXISTS excluded_dates DATE[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS original_event_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS exception_date DATE NULL;

UPDATE events SET title = '（无标题日程）' WHERE btrim(title) = '';

CREATE INDEX IF NOT EXISTS idx_events_ns_exceptions
    ON events (namespace, original_event_id, exception_date)
    WHERE original_event_id IS NOT NULL AND deleted_at IS NULL;
