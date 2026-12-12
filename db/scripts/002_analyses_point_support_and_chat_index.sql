-- Migration 002: point analyses, locality links, chat ordering.
-- Run after 001_add_mineral_localities.sql on an existing project.
BEGIN;

-- analyses: allow point analyses (no site) and link to localities
ALTER TABLE public.analyses ALTER COLUMN site_id DROP NOT NULL;
ALTER TABLE public.analyses ADD COLUMN IF NOT EXISTS locality_id TEXT
    REFERENCES public.mineral_localities(id) ON DELETE SET NULL;

-- Cache key used by the backend upsert (on_conflict). Idempotent.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'analyses_cache_key'
    ) THEN
        ALTER TABLE public.analyses
            ADD CONSTRAINT analyses_cache_key
            UNIQUE (site_id, lat, lon, analysis_type, radius_km, date_range);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS analyses_point_idx
    ON public.analyses (lat, lon, analysis_type, radius_km) WHERE site_id IS NULL;

-- chat_messages: index for per-thread history loading
CREATE INDEX IF NOT EXISTS chat_messages_session_idx
    ON public.chat_messages (session_id, site_id, created_at, id);

COMMIT;
