BEGIN;

-- 1. Allow priority sites to have missing coordinates.
ALTER TABLE public.mineral_sites
    ALTER COLUMN lat DROP NOT NULL,
    ALTER COLUMN lon DROP NOT NULL;

-- 2. Ensure latitude and longitude are supplied together.
ALTER TABLE public.mineral_sites
    ADD CONSTRAINT mineral_sites_coordinates_pair_check
    CHECK (
        (lat IS NULL AND lon IS NULL)
        OR
        (lat IS NOT NULL AND lon IS NOT NULL)
    );

-- 3. Create individual mineral locality records.
CREATE TABLE public.mineral_localities (
    id TEXT PRIMARY KEY,

    site_id TEXT NOT NULL
        REFERENCES public.mineral_sites(id)
        ON DELETE CASCADE,

    name TEXT NOT NULL,
    massif TEXT,
    locality_type TEXT,

    lat DOUBLE PRECISION,
    lon DOUBLE PRECISION,

    geom GEOGRAPHY(Point, 4326),

    location_precision TEXT NOT NULL DEFAULT 'area',

    geological_summary TEXT,

    source_name TEXT,
    source_url TEXT,
    source_reference TEXT,

    coordinate_datum TEXT,
    confidence TEXT,
    limitations TEXT,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT mineral_localities_coordinates_pair_check
        CHECK (
            (lat IS NULL AND lon IS NULL)
            OR
            (lat IS NOT NULL AND lon IS NOT NULL)
        ),

    CONSTRAINT mineral_localities_latitude_check
        CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),

    CONSTRAINT mineral_localities_longitude_check
        CHECK (lon IS NULL OR lon BETWEEN -180 AND 180)
);

-- 4. Add spatial index.
CREATE INDEX mineral_localities_geom_idx
    ON public.mineral_localities
    USING GIST (geom);

-- 5. Add site relationship index.
CREATE INDEX mineral_localities_site_id_idx
    ON public.mineral_localities(site_id);
-- 5A. Automatically maintain geographic coordinates.
CREATE OR REPLACE FUNCTION public.update_mineral_locality_geom()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.lat IS NULL OR NEW.lon IS NULL THEN
        NEW.geom := NULL;
    ELSE
        NEW.geom := ST_SetSRID(
            ST_MakePoint(NEW.lon, NEW.lat),
            4326
        )::geography;
    END IF;

    NEW.updated_at := NOW();

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER mineral_localities_geom_trigger
BEFORE INSERT OR UPDATE ON public.mineral_localities
FOR EACH ROW
EXECUTE FUNCTION public.update_mineral_locality_geom();

-- 6. Enable Row Level Security.
ALTER TABLE public.mineral_localities
    ENABLE ROW LEVEL SECURITY;

COMMIT;