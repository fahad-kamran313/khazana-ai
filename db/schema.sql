-- =============================================================================
-- Khazana AI - canonical database schema (Supabase / PostgreSQL 15+)
--
-- Fresh install: run this whole file once in the Supabase SQL editor.
-- Existing project: do NOT run this; apply db/scripts/*.sql in order instead.
--
-- Tables
--   mineral_sites       curated and USGS mineral sites shown on the map
--   mineral_localities  individual mines / showings belonging to a site
--   analyses            cached Google Earth Engine results (site, locality or point)
--   documents           chunked text of public-domain geological reports (full-text search)
--   chat_messages       AI geologist conversation history per session and site
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- mineral_sites
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mineral_sites (
    id                  TEXT PRIMARY KEY,                       -- e.g. 'PK001'
    name                TEXT NOT NULL,
    commodity           TEXT NOT NULL,                          -- e.g. 'copper_gold'
    commodity_group     TEXT NOT NULL
                        CHECK (commodity_group IN ('metal','industrial','energy','gemstone')),
    deposit_type        TEXT,
    status              TEXT
                        CHECK (status IS NULL OR status IN ('producing','development','exploration','occurrence')),
    province            TEXT NOT NULL,
    district            TEXT,
    lat                 DOUBLE PRECISION,
    lon                 DOUBLE PRECISION,
    location_precision  TEXT NOT NULL DEFAULT 'area'
                        CHECK (location_precision IN ('exact','area')),
    tier                SMALLINT NOT NULL DEFAULT 3 CHECK (tier BETWEEN 1 AND 3),
    verified            BOOLEAN NOT NULL DEFAULT FALSE,
    data_origin         TEXT NOT NULL DEFAULT 'curated'
                        CHECK (data_origin IN ('usgs','curated')),
    summary             TEXT,
    source_name         TEXT,
    source_url          TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT mineral_sites_coordinates_pair_check
        CHECK ((lat IS NULL AND lon IS NULL) OR (lat IS NOT NULL AND lon IS NOT NULL)),
    CONSTRAINT mineral_sites_latitude_check  CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
    CONSTRAINT mineral_sites_longitude_check CHECK (lon IS NULL OR lon BETWEEN -180 AND 180)
);

CREATE INDEX IF NOT EXISTS mineral_sites_province_idx  ON public.mineral_sites (province);
CREATE INDEX IF NOT EXISTS mineral_sites_commodity_idx ON public.mineral_sites (commodity);
CREATE INDEX IF NOT EXISTS mineral_sites_latlon_idx    ON public.mineral_sites (lat, lon);

-- -----------------------------------------------------------------------------
-- mineral_localities
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mineral_localities (
    id                  TEXT PRIMARY KEY,                       -- e.g. 'MB001'
    site_id             TEXT NOT NULL REFERENCES public.mineral_sites(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    massif              TEXT,
    locality_type       TEXT,
    lat                 DOUBLE PRECISION,
    lon                 DOUBLE PRECISION,
    geom                GEOGRAPHY(Point, 4326),
    location_precision  TEXT NOT NULL DEFAULT 'area',
    geological_summary  TEXT,
    source_name         TEXT,
    source_url          TEXT,
    source_reference    TEXT,
    coordinate_datum    TEXT,
    confidence          TEXT,
    limitations         TEXT,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT mineral_localities_coordinates_pair_check
        CHECK ((lat IS NULL AND lon IS NULL) OR (lat IS NOT NULL AND lon IS NOT NULL)),
    CONSTRAINT mineral_localities_latitude_check  CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
    CONSTRAINT mineral_localities_longitude_check CHECK (lon IS NULL OR lon BETWEEN -180 AND 180)
);

CREATE INDEX IF NOT EXISTS mineral_localities_geom_idx    ON public.mineral_localities USING GIST (geom);
CREATE INDEX IF NOT EXISTS mineral_localities_site_id_idx ON public.mineral_localities (site_id);

CREATE OR REPLACE FUNCTION public.update_mineral_locality_geom()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.lat IS NULL OR NEW.lon IS NULL THEN
        NEW.geom := NULL;
    ELSE
        NEW.geom := ST_SetSRID(ST_MakePoint(NEW.lon, NEW.lat), 4326)::geography;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS mineral_localities_geom_trigger ON public.mineral_localities;
CREATE TRIGGER mineral_localities_geom_trigger
BEFORE INSERT OR UPDATE ON public.mineral_localities
FOR EACH ROW EXECUTE FUNCTION public.update_mineral_locality_geom();

-- -----------------------------------------------------------------------------
-- analyses  (one row per cached Earth Engine result)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.analyses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    site_id         TEXT REFERENCES public.mineral_sites(id) ON DELETE CASCADE,   -- NULL for point analyses
    locality_id     TEXT REFERENCES public.mineral_localities(id) ON DELETE SET NULL,
    lat             DOUBLE PRECISION NOT NULL,
    lon             DOUBLE PRECISION NOT NULL,
    analysis_type   TEXT NOT NULL
                    CHECK (analysis_type IN ('iron_oxide','clay_alteration','terrain','ndvi','regional_anomaly')),
    radius_km       SMALLINT NOT NULL CHECK (radius_km IN (5, 10, 25)),
    date_range      TEXT NOT NULL,                          -- e.g. '2024-04-01..2024-10-31' or 'static'
    numbers         JSONB NOT NULL,
    overlay_url     TEXT,
    bounds          JSONB,
    legend          JSONB,
    explanation     TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Cache key used by the backend upsert (on_conflict). Point analyses have site_id NULL
    -- and are inserted after an explicit lookup, so NULL distinctness is not a problem.
    CONSTRAINT analyses_cache_key UNIQUE (site_id, lat, lon, analysis_type, radius_km, date_range)
);

CREATE INDEX IF NOT EXISTS analyses_site_id_idx  ON public.analyses (site_id);
CREATE INDEX IF NOT EXISTS analyses_point_idx    ON public.analyses (lat, lon, analysis_type, radius_km) WHERE site_id IS NULL;

-- -----------------------------------------------------------------------------
-- documents  (chunked report passages for full-text search)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
    id              BIGSERIAL PRIMARY KEY,
    file_name       TEXT NOT NULL,
    title           TEXT NOT NULL,
    source_name     TEXT NOT NULL,
    source_url      TEXT,
    site_id         TEXT REFERENCES public.mineral_sites(id) ON DELETE SET NULL,
    page            INTEGER NOT NULL,
    chunk_index     INTEGER NOT NULL,
    text            TEXT NOT NULL,
    search_vector   TSVECTOR GENERATED ALWAYS AS (
                        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(text, ''))
                    ) STORED,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT documents_chunk_key UNIQUE (file_name, page, chunk_index)
);

CREATE INDEX IF NOT EXISTS documents_search_vector_idx ON public.documents USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS documents_site_id_idx       ON public.documents (site_id);

-- -----------------------------------------------------------------------------
-- chat_messages
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id              BIGSERIAL PRIMARY KEY,                  -- monotonic, used as a tie-breaker in ordering
    user_id         TEXT,                                   -- Firebase uid, NULL when sign-in is off
    session_id      TEXT NOT NULL,
    site_id         TEXT REFERENCES public.mineral_sites(id) ON DELETE SET NULL,
    role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content         TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON public.chat_messages (user_id, session_id, site_id, created_at, id);

-- -----------------------------------------------------------------------------
-- Row Level Security
-- The backend uses the service-role (secret) key, which bypasses RLS. Enabling RLS with
-- no policies blocks the anon key entirely, which is the intended posture.
-- -----------------------------------------------------------------------------
ALTER TABLE public.mineral_sites      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mineral_localities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analyses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages      ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Storage: create a PUBLIC bucket named after SUPABASE_OVERLAY_BUCKET (default 'overlays')
-- in the Supabase dashboard. Overlay PNGs are written as
--   {site_id}/{analysis_type}_{radius}km.png
--   {site_id}/{locality_id}_{analysis_type}_{radius}km.png
--   points/{lat}_{lon}/{analysis_type}_{radius}km.png
-- -----------------------------------------------------------------------------
