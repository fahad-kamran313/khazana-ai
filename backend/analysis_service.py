import logging
from typing import Callable

from earth_engine import (
    ANALYSIS_DATE_RANGES,
    EarthEngineError,
    compute_analysis,
    compute_terrain_analysis,
)

logger = logging.getLogger(__name__)

ANALYSIS_SELECT_COLUMNS = (
    "id,site_id,lat,lon,analysis_type,radius_km,numbers,"
    "overlay_url,bounds,legend,explanation,created_at"
)


def format_analysis_row(row: dict, *, cached: bool) -> dict:
    """Format a database row from the analyses table into the v4 API response shape."""
    image_url = row.get("overlay_url")
    overlay = (
        {
            "image_url": image_url,
            "bounds": row.get("bounds"),
            "legend": row.get("legend"),
        }
        if image_url
        else None
    )
    return {
        "analysis_id": row["id"],
        "site_id": row["site_id"],
        "lat": row["lat"],
        "lon": row["lon"],
        "analysis_type": row["analysis_type"],
        "radius_km": row["radius_km"],
        "numbers": row["numbers"],
        "overlay": overlay,
        "explanation": row["explanation"],
        "cached": cached,
        "created_at": row["created_at"],
    }


def make_overlay_uploader(
    supabase_client,
    bucket_name: str | None,
) -> Callable[[str, bytes], str | None] | None:
    """Return a Supabase Storage PNG uploader if an overlay bucket is configured."""
    if not bucket_name:
        return None

    def _upload(storage_path: str, png_bytes: bytes) -> str | None:
        try:
            bucket = supabase_client.storage.from_(bucket_name)
            bucket.upload(
                storage_path,
                png_bytes,
                {"content-type": "image/png", "upsert": "true"},
            )
            return bucket.get_public_url(storage_path)
        except Exception as exc:
            logger.warning(
                "Overlay upload to bucket '%s' failed: %s",
                bucket_name,
                type(exc).__name__,
            )
            return None

    return _upload


def run_site_analysis(
    supabase_client,
    *,
    site_id: str,
    analysis_type: str,
    radius_km: int,
    compute_fn: Callable[..., dict] | None = None,
    overlay_bucket: str | None = None,
) -> tuple[int, dict]:
    """Check Supabase cache for a site's analysis; compute and store on miss."""
    date_range = ANALYSIS_DATE_RANGES.get(analysis_type)
    if date_range is None:
        return 422, {
            "error": f"Unsupported analysis_type: {analysis_type}",
            "code": "INVALID_INPUT",
        }

    site_result = (
        supabase_client.table("mineral_sites")
        .select("id,name,lat,lon")
        .eq("id", site_id)
        .limit(1)
        .execute()
    )

    if not site_result.data:
        return 404, {"error": "Site not found", "code": "SITE_NOT_FOUND"}

    site = site_result.data[0]
    if site.get("lat") is None or site.get("lon") is None:
        return 422, {
            "error": (
                "Satellite analysis is unavailable because this site does not have "
                "confirmed coordinates yet."
            ),
            "code": "INVALID_INPUT",
        }

    lat = float(site["lat"])
    lon = float(site["lon"])

    cached_result = (
        supabase_client.table("analyses")
        .select(ANALYSIS_SELECT_COLUMNS)
        .eq("site_id", site_id)
        .eq("lat", lat)
        .eq("lon", lon)
        .eq("analysis_type", analysis_type)
        .eq("radius_km", radius_km)
        .eq("date_range", date_range)
        .limit(1)
        .execute()
    )

    if cached_result.data:
        return 200, format_analysis_row(cached_result.data[0], cached=True)

    uploader = make_overlay_uploader(supabase_client, overlay_bucket)
    runner = compute_fn or (lambda **kw: compute_analysis(analysis_type, **kw))
    try:
        computed = runner(
            lat=lat,
            lon=lon,
            radius_km=radius_km,
            site_id=site_id,
            site_name=site.get("name"),
            overlay_uploader=uploader,
        )
    except EarthEngineError as exc:
        return 503, {"error": str(exc), "code": "ANALYSIS_FAILED"}

    overlay = computed.get("overlay")
    row_to_store = {
        "site_id": site_id,
        "lat": lat,
        "lon": lon,
        "analysis_type": analysis_type,
        "radius_km": radius_km,
        "date_range": computed["date_range"],
        "numbers": computed["numbers"],
        "overlay_url": overlay["image_url"] if overlay else None,
        "bounds": overlay["bounds"] if overlay else None,
        "legend": overlay["legend"] if overlay else None,
        "explanation": computed["explanation"],
    }

    saved_result = (
        supabase_client.table("analyses")
        .upsert(
            row_to_store,
            on_conflict="site_id,lat,lon,analysis_type,radius_km,date_range",
        )
        .execute()
    )

    if not saved_result.data:
        return 500, {
            "error": "Failed to save analysis result",
            "code": "INTERNAL_ERROR",
        }

    return 200, format_analysis_row(saved_result.data[0], cached=False)


def run_site_terrain_analysis(
    supabase_client,
    *,
    site_id: str,
    radius_km: int,
    compute_fn: Callable[..., dict] = compute_terrain_analysis,
    overlay_bucket: str | None = None,
) -> tuple[int, dict]:
    """Backward-compatible wrapper for terrain-only site analysis."""
    return run_site_analysis(
        supabase_client,
        site_id=site_id,
        analysis_type="terrain",
        radius_km=radius_km,
        compute_fn=compute_fn,
        overlay_bucket=overlay_bucket,
    )
