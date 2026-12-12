"""Analysis orchestration: cache lookup in Supabase, Earth Engine compute on miss, persistence.

Three entry points:

* ``run_site_analysis``   - analysis centred on a mineral site (or one of its localities).
* ``run_point_analysis``  - analysis centred on an arbitrary coordinate inside Pakistan.
* ``fetch_site_localities`` - localities (sub-sites with their own coordinates) for a site.

Every function returns ``(http_status, body)`` so HTTP handlers and chat tools share one path.
"""

from __future__ import annotations

import logging
from typing import Any, Callable

from earth_engine import (
    ANALYSIS_DATE_RANGES,
    EarthEngineError,
    compute_analysis,
    compute_terrain_analysis,
)

logger = logging.getLogger(__name__)

ANALYSIS_SELECT_COLUMNS = (
    "id,site_id,locality_id,lat,lon,analysis_type,radius_km,numbers,"
    "overlay_url,bounds,legend,explanation,created_at"
)

LOCALITY_SELECT_COLUMNS = (
    "id,site_id,name,massif,locality_type,lat,lon,location_precision,"
    "geological_summary,source_name,source_url,confidence,limitations"
)

PAKISTAN_LAT_RANGE = (23.0, 38.0)
PAKISTAN_LON_RANGE = (60.0, 78.0)

ComputeFn = Callable[..., dict]


def is_within_pakistan(lat: float, lon: float) -> bool:
    return PAKISTAN_LAT_RANGE[0] <= lat <= PAKISTAN_LAT_RANGE[1] and (
        PAKISTAN_LON_RANGE[0] <= lon <= PAKISTAN_LON_RANGE[1]
    )


def format_analysis_row(row: dict, *, cached: bool) -> dict:
    """Shape a row from the ``analyses`` table into the public API response."""
    image_url = row.get("overlay_url")
    overlay = (
        {"image_url": image_url, "bounds": row.get("bounds"), "legend": row.get("legend")}
        if image_url
        else None
    )
    return {
        "analysis_id": row["id"],
        "site_id": row.get("site_id"),
        "locality_id": row.get("locality_id"),
        "lat": row["lat"],
        "lon": row["lon"],
        "analysis_type": row["analysis_type"],
        "radius_km": row["radius_km"],
        "numbers": row["numbers"],
        "overlay": overlay,
        "explanation": row["explanation"],
        "cached": cached,
        "created_at": row.get("created_at"),
    }


def format_locality_row(row: dict) -> dict:
    """Shape a row from ``mineral_localities`` into the public API response."""
    lat = row.get("lat")
    lon = row.get("lon")
    return {
        "id": row["id"],
        "site_id": row["site_id"],
        "name": row.get("name"),
        "massif": row.get("massif"),
        "locality_type": row.get("locality_type"),
        "lat": float(lat) if lat is not None else None,
        "lon": float(lon) if lon is not None else None,
        "location_precision": row.get("location_precision") or "area",
        "geological_summary": row.get("geological_summary"),
        "source_name": row.get("source_name"),
        "source_url": row.get("source_url"),
        "confidence": row.get("confidence"),
        "limitations": row.get("limitations"),
    }


def make_overlay_uploader(
    supabase_client: Any,
    bucket_name: str | None,
) -> Callable[[str, bytes], str | None] | None:
    """Return a Supabase Storage PNG uploader when an overlay bucket is configured."""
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
        except Exception as exc:  # noqa: BLE001 - storage failures must not fail the analysis
            logger.warning(
                "Overlay upload to bucket '%s' failed: %s", bucket_name, type(exc).__name__
            )
            return None

    return _upload


def fetch_site_localities(supabase_client: Any, site_id: str) -> tuple[int, Any]:
    """Return ``(200, [localities])`` for a site, or a v4 error tuple."""
    site_result = (
        supabase_client.table("mineral_sites").select("id").eq("id", site_id).limit(1).execute()
    )
    if not site_result.data:
        return 404, {"error": "Site not found", "code": "SITE_NOT_FOUND"}

    result = (
        supabase_client.table("mineral_localities")
        .select(LOCALITY_SELECT_COLUMNS)
        .eq("site_id", site_id)
        .order("id")
        .execute()
    )
    return 200, [format_locality_row(row) for row in (result.data or [])]


def _error(status: int, message: str, code: str) -> tuple[int, dict]:
    return status, {"error": message, "code": code}


def _compute_and_store(
    supabase_client: Any,
    *,
    site_id: str | None,
    locality_id: str | None,
    lat: float,
    lon: float,
    analysis_type: str,
    radius_km: int,
    date_range: str,
    target_name: str | None,
    compute_fn: ComputeFn | None,
    overlay_bucket: str | None,
) -> tuple[int, dict]:
    """Shared cache-check, compute, persist flow for site, locality and point analyses."""
    cache_query = (
        supabase_client.table("analyses")
        .select(ANALYSIS_SELECT_COLUMNS)
        .eq("lat", lat)
        .eq("lon", lon)
        .eq("analysis_type", analysis_type)
        .eq("radius_km", radius_km)
        .eq("date_range", date_range)
    )
    if site_id is None:
        cache_query = cache_query.is_("site_id", "null")
    else:
        cache_query = cache_query.eq("site_id", site_id)
    cached = cache_query.limit(1).execute()
    if cached.data:
        return 200, format_analysis_row(cached.data[0], cached=True)

    uploader = make_overlay_uploader(supabase_client, overlay_bucket)
    runner = compute_fn or (lambda **kw: compute_analysis(analysis_type, **kw))
    compute_kwargs: dict[str, Any] = {
        "lat": lat,
        "lon": lon,
        "radius_km": radius_km,
        "site_id": site_id,
        "site_name": target_name,
        "overlay_uploader": uploader,
    }
    if locality_id is not None:
        compute_kwargs["locality_id"] = locality_id

    try:
        computed = runner(**compute_kwargs)
    except EarthEngineError as exc:
        return _error(503, str(exc), "ANALYSIS_FAILED")

    overlay = computed.get("overlay")
    row = {
        "site_id": site_id,
        "locality_id": locality_id,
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

    if site_id is None:
        # Postgres unique constraints treat NULLs as distinct, so point rows use insert.
        saved = supabase_client.table("analyses").insert(row).execute()
    else:
        saved = (
            supabase_client.table("analyses")
            .upsert(row, on_conflict="site_id,lat,lon,analysis_type,radius_km,date_range")
            .execute()
        )

    if not saved.data:
        return _error(500, "Failed to save analysis result", "INTERNAL_ERROR")
    return 200, format_analysis_row(saved.data[0], cached=False)


def run_site_analysis(
    supabase_client: Any,
    *,
    site_id: str,
    analysis_type: str,
    radius_km: int,
    locality_id: str | None = None,
    compute_fn: ComputeFn | None = None,
    overlay_bucket: str | None = None,
) -> tuple[int, dict]:
    """Analysis for a site, or for one of its localities when ``locality_id`` is given."""
    date_range = ANALYSIS_DATE_RANGES.get(analysis_type)
    if date_range is None:
        return _error(422, f"Unsupported analysis_type: {analysis_type}", "INVALID_INPUT")

    site_result = (
        supabase_client.table("mineral_sites")
        .select("id,name,lat,lon")
        .eq("id", site_id)
        .limit(1)
        .execute()
    )
    if not site_result.data:
        return _error(404, "Site not found", "SITE_NOT_FOUND")

    site = site_result.data[0]
    target_name = site.get("name")

    if locality_id is not None:
        loc_result = (
            supabase_client.table("mineral_localities")
            .select("id,site_id,name,lat,lon")
            .eq("id", locality_id)
            .eq("site_id", site_id)
            .limit(1)
            .execute()
        )
        if not loc_result.data:
            return _error(404, "Locality not found for site", "SITE_NOT_FOUND")
        locality = loc_result.data[0]
        if locality.get("lat") is None or locality.get("lon") is None:
            return _error(
                422,
                "Satellite analysis is unavailable because this locality does not have "
                "confirmed coordinates yet.",
                "INVALID_INPUT",
            )
        lat = float(locality["lat"])
        lon = float(locality["lon"])
        if locality.get("name"):
            target_name = (
                f"{site['name']} ({locality['name']})" if site.get("name") else locality["name"]
            )
    else:
        if site.get("lat") is None or site.get("lon") is None:
            return _error(
                422,
                "Satellite analysis is unavailable because this site does not have "
                "confirmed coordinates yet. Choose one of its localities instead.",
                "INVALID_INPUT",
            )
        lat = float(site["lat"])
        lon = float(site["lon"])

    return _compute_and_store(
        supabase_client,
        site_id=site_id,
        locality_id=locality_id,
        lat=lat,
        lon=lon,
        analysis_type=analysis_type,
        radius_km=radius_km,
        date_range=date_range,
        target_name=target_name,
        compute_fn=compute_fn,
        overlay_bucket=overlay_bucket,
    )


def run_point_analysis(
    supabase_client: Any,
    *,
    lat: float,
    lon: float,
    analysis_type: str,
    radius_km: int,
    compute_fn: ComputeFn | None = None,
    overlay_bucket: str | None = None,
) -> tuple[int, dict]:
    """Analysis centred on an arbitrary coordinate inside Pakistan (no site record)."""
    date_range = ANALYSIS_DATE_RANGES.get(analysis_type)
    if date_range is None:
        return _error(422, f"Unsupported analysis_type: {analysis_type}", "INVALID_INPUT")
    if not is_within_pakistan(lat, lon):
        return _error(
            422,
            "Coordinates must be inside Pakistan bounds (lat 23..38, lon 60..78)",
            "INVALID_INPUT",
        )

    lat = round(float(lat), 4)
    lon = round(float(lon), 4)
    return _compute_and_store(
        supabase_client,
        site_id=None,
        locality_id=None,
        lat=lat,
        lon=lon,
        analysis_type=analysis_type,
        radius_km=radius_km,
        date_range=date_range,
        target_name=f"{lat:.4f}, {lon:.4f}",
        compute_fn=compute_fn,
        overlay_bucket=overlay_bucket,
    )


def run_site_terrain_analysis(
    supabase_client: Any,
    *,
    site_id: str,
    radius_km: int,
    compute_fn: ComputeFn = compute_terrain_analysis,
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
