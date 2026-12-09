import json
import logging
import os
from pathlib import Path
from typing import Callable

import ee
import httpx

from database import settings

logger = logging.getLogger(__name__)

TERRAIN_DATASET = "USGS/SRTMGL1_003"
TERRAIN_DATE_RANGE = "static"
TERRAIN_PALETTE = ["2b83ba", "abdda4", "ffffbf", "fdae61", "d7191c"]

_ee_initialized = False


class EarthEngineError(RuntimeError):
    """Raised when Google Earth Engine initialization or computation fails."""


def _get_setting(key: str) -> str | None:
    value = settings.get(key) or os.environ.get(key)
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


def initialize_earth_engine() -> None:
    """Initialize Google Earth Engine once using backend/.env or environment config."""
    global _ee_initialized
    if _ee_initialized:
        return

    project = _get_setting("EE_PROJECT") or _get_setting("GOOGLE_CLOUD_PROJECT")
    service_account = _get_setting("EE_SERVICE_ACCOUNT")
    key_file_raw = _get_setting("EE_PRIVATE_KEY_FILE") or _get_setting(
        "GOOGLE_APPLICATION_CREDENTIALS"
    )

    try:
        if key_file_raw:
            key_path = Path(key_file_raw)
            if not key_path.is_absolute():
                key_path = Path(__file__).resolve().parent / key_path
            if not key_path.exists():
                raise EarthEngineError(
                    "Configured Earth Engine service account key file was not found."
                )

            if not service_account or not project:
                with key_path.open("r", encoding="utf-8") as handle:
                    key_meta = json.load(handle)
                service_account = service_account or key_meta.get("client_email")
                project = project or key_meta.get("project_id")

            if not service_account:
                raise EarthEngineError(
                    "EE_SERVICE_ACCOUNT is missing and client_email was not found in the key file."
                )

            credentials = ee.ServiceAccountCredentials(service_account, str(key_path))
            if project:
                ee.Initialize(credentials=credentials, project=project)
            else:
                ee.Initialize(credentials=credentials)
        elif project:
            ee.Initialize(project=project)
        else:
            raise EarthEngineError(
                "Google Earth Engine is not configured. Set EE_PROJECT and "
                "EE_PRIVATE_KEY_FILE (or authenticate locally with EE_PROJECT) in backend/.env."
            )
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Google Earth Engine initialization failed: {type(exc).__name__}"
        ) from exc

    _ee_initialized = True


def build_terrain_explanation(
    numbers: dict[str, float],
    radius_km: int,
    site_name: str | None = None,
) -> str:
    """Build a plain-language reading of terrain metrics, including screening limits."""
    mean_elev = numbers["elevation_mean_m"]
    max_elev = numbers["elevation_max_m"]
    mean_slope = numbers["slope_mean_deg"]

    if mean_slope < 5:
        relief = "relatively gentle terrain"
    elif mean_slope < 15:
        relief = "moderately sloped terrain"
    else:
        relief = "steep, rugged terrain"

    location_label = site_name or "the selected site"
    return (
        f"Within {radius_km} km of {location_label}, SRTM 30 m elevation averages "
        f"{mean_elev:.1f} m (peaking at {max_elev:.1f} m) with an average slope of "
        f"{mean_slope:.1f} degrees, indicating {relief}. "
        f"This is satellite-derived screening information and not a ground topographic "
        f"survey or resource estimate."
    )


def _extract_bounds(region: ee.Geometry) -> dict[str, float] | None:
    ring = region.bounds().coordinates().getInfo()[0]
    lons = [pt[0] for pt in ring]
    lats = [pt[1] for pt in ring]
    return {
        "south": round(float(min(lats)), 6),
        "west": round(float(min(lons)), 6),
        "north": round(float(max(lats)), 6),
        "east": round(float(max(lons)), 6),
    }


def _try_build_terrain_overlay(
    dem: ee.Image,
    region: ee.Geometry,
    numbers: dict[str, float],
    site_id: str,
    radius_km: int,
    overlay_uploader: Callable[[str, bytes], str | None],
) -> dict | None:
    """Render an elevation PNG from Earth Engine and upload it to Supabase Storage."""
    try:
        min_vis = max(0, int(numbers["elevation_mean_m"] - 500))
        max_vis = max(min_vis + 100, int(numbers["elevation_max_m"]))
        vis_image = dem.clip(region).visualize(
            min=min_vis,
            max=max_vis,
            palette=TERRAIN_PALETTE,
        )
        thumb_url = vis_image.getThumbURL(
            {
                "region": region.bounds(),
                "dimensions": 512,
                "format": "png",
            }
        )
        response = httpx.get(thumb_url, timeout=30.0)
        response.raise_for_status()

        storage_path = f"{site_id}/terrain_{radius_km}km.png"
        public_url = overlay_uploader(storage_path, response.content)
        if not public_url:
            return None

        bounds = _extract_bounds(region)
        return {
            "image_url": public_url,
            "bounds": bounds,
            "legend": {
                "label": "Elevation (m)",
                "min": min_vis,
                "max": max_vis,
            },
        }
    except Exception as exc:
        logger.warning("Skipping terrain overlay generation: %s", type(exc).__name__)
        return None


def compute_terrain_analysis(
    *,
    lat: float,
    lon: float,
    radius_km: int,
    site_id: str,
    site_name: str | None = None,
    overlay_uploader: Callable[[str, bytes], str | None] | None = None,
) -> dict:
    """Compute SRTM terrain metrics (elevation mean/max, slope mean) via Google Earth Engine."""
    initialize_earth_engine()

    try:
        # Earth Engine uses [lon, lat] order.
        region = ee.Geometry.Point([lon, lat]).buffer(radius_km * 1000)
        dem = ee.Image(TERRAIN_DATASET).select("elevation")
        slope = ee.Terrain.slope(dem).select("slope")
        combined = dem.addBands(slope)

        reducer = ee.Reducer.mean().combine(ee.Reducer.max(), sharedInputs=True)
        stats = combined.reduceRegion(
            reducer=reducer,
            geometry=region,
            scale=30,
            maxPixels=1e8,
            bestEffort=True,
        ).getInfo()
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine terrain computation failed: {type(exc).__name__}"
        ) from exc

    if not isinstance(stats, dict):
        raise EarthEngineError("Earth Engine returned no terrain statistics.")

    elevation_mean = stats.get("elevation_mean")
    elevation_max = stats.get("elevation_max")
    slope_mean = stats.get("slope_mean")

    if elevation_mean is None or elevation_max is None or slope_mean is None:
        raise EarthEngineError(
            "Earth Engine returned incomplete terrain statistics for this location."
        )

    numbers = {
        "elevation_mean_m": round(float(elevation_mean), 2),
        "elevation_max_m": round(float(elevation_max), 2),
        "slope_mean_deg": round(float(slope_mean), 2),
    }

    overlay = None
    if overlay_uploader is not None:
        overlay = _try_build_terrain_overlay(
            dem=dem,
            region=region,
            numbers=numbers,
            site_id=site_id,
            radius_km=radius_km,
            overlay_uploader=overlay_uploader,
        )

    return {
        "date_range": TERRAIN_DATE_RANGE,
        "numbers": numbers,
        "overlay": overlay,
        "explanation": build_terrain_explanation(numbers, radius_km, site_name),
    }
