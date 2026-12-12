import json
import logging
import os
from pathlib import Path
from typing import Callable

import ee
import google.auth
import httpx

from config import get_setting

logger = logging.getLogger(__name__)

TERRAIN_DATASET = "USGS/SRTMGL1_003"
TERRAIN_DATE_RANGE = "static"
TERRAIN_PALETTE = ["2b83ba", "abdda4", "ffffbf", "fdae61", "d7191c"]

S2_DATASET = "COPERNICUS/S2_SR_HARMONIZED"
CLOUD_SCORE_DATASET = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
S2_START_DATE = "2024-04-01"
S2_END_DATE = "2024-10-31"
S2_DATE_RANGE = f"{S2_START_DATE}..{S2_END_DATE}"
CLOUD_CLEAR_THRESHOLD = 0.60
MAX_SCENE_CLOUD_PCT = 30
MIN_REFLECTANCE_DENOM = 0.001
VEGETATED_NDVI_THRESHOLD = 0.20

MINERAL_PALETTE = ["2c7bb6", "abd9e9", "ffffbf", "fdae61", "d7191c"]
NDVI_PALETTE = ["8c510a", "d8b365", "f6e8c3", "a6dba0", "1b7837"]

ANALYSIS_DATE_RANGES: dict[str, str] = {
    "terrain": TERRAIN_DATE_RANGE,
    "iron_oxide": S2_DATE_RANGE,
    "clay_alteration": S2_DATE_RANGE,
    "ndvi": S2_DATE_RANGE,
    "regional_anomaly": S2_DATE_RANGE,
}

EE_SCOPES = [
    "https://www.googleapis.com/auth/earthengine",
    "https://www.googleapis.com/auth/cloud-platform",
]

_ee_initialized = False


class EarthEngineError(RuntimeError):
    """Raised when Google Earth Engine initialization or computation fails."""


def initialize_earth_engine() -> None:
    """Initialize Google Earth Engine once using backend/.env or environment config."""
    global _ee_initialized
    if _ee_initialized:
        return

    project = get_setting("EE_PROJECT") or get_setting("GOOGLE_CLOUD_PROJECT")
    service_account = get_setting("EE_SERVICE_ACCOUNT")
    key_file_raw = get_setting("EE_PRIVATE_KEY_FILE") or get_setting(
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
        elif project and os.environ.get("K_SERVICE"):
            # On Cloud Run the attached service account signs in, so no key file is needed.
            credentials, _ = google.auth.default(scopes=EE_SCOPES)
            ee.Initialize(credentials=credentials, project=project)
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


def _extract_bounds(region: ee.Geometry) -> dict[str, float]:
    ring = region.bounds().coordinates().getInfo()[0]
    lons = [pt[0] for pt in ring]
    lats = [pt[1] for pt in ring]
    return {
        "south": round(float(min(lats)), 6),
        "west": round(float(min(lons)), 6),
        "north": round(float(max(lats)), 6),
        "east": round(float(max(lons)), 6),
    }


def _try_build_overlay(
    *,
    image: ee.Image,
    region: ee.Geometry,
    vis_params: dict,
    storage_path: str,
    legend: dict,
    overlay_uploader: Callable[[str, bytes], str | None],
) -> dict | None:
    """Render a PNG overlay from Earth Engine and upload it to Supabase Storage."""
    try:
        vis_image = image.clip(region).visualize(**vis_params)
        thumb_url = vis_image.getThumbURL(
            {
                "region": region.bounds(),
                "dimensions": 384,
                "format": "png",
            }
        )
        response = httpx.get(thumb_url, timeout=60.0)
        response.raise_for_status()

        public_url = overlay_uploader(storage_path, response.content)
        if not public_url:
            return None

        bounds = _extract_bounds(region)
        return {
            "image_url": public_url,
            "bounds": bounds,
            "legend": legend,
        }
    except Exception as exc:
        logger.warning(
            "Skipping overlay generation for %s: %s",
            storage_path,
            type(exc).__name__,
        )
        return None


def _build_s2_composite(region: ee.Geometry) -> ee.Image:
    """Build a cloud-masked Sentinel-2 SR Harmonized median composite using Cloud Score+."""
    s2 = (
        ee.ImageCollection(S2_DATASET)
        .filterBounds(region)
        .filterDate(S2_START_DATE, S2_END_DATE)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", MAX_SCENE_CLOUD_PCT))
    )
    cs_plus = (
        ee.ImageCollection(CLOUD_SCORE_DATASET)
        .filterBounds(region)
        .filterDate(S2_START_DATE, S2_END_DATE)
    )
    linked = s2.linkCollection(cs_plus, ["cs"])

    def _mask_and_scale(img: ee.Image) -> ee.Image:
        clear_mask = img.select("cs").gte(CLOUD_CLEAR_THRESHOLD)
        return (
            img.updateMask(clear_mask)
            .select(["B2", "B4", "B8", "B11", "B12"])
            .multiply(0.0001)
        )

    return linked.map(_mask_and_scale).median()


def _local_scale_meters(radius_km: int) -> int:
    return 60 if radius_km >= 25 else 30


def _regional_buffer_meters(radius_km: int) -> int:
    return max(radius_km * 3, 50) * 1000


def _compute_regional_percentile(
    index_image: ee.Image,
    local_mean: float,
    regional_region: ee.Geometry,
) -> float:
    """Compute empirical percentile (0-100) of local_mean within regional_region."""
    pct_stats = (
        index_image.lte(local_mean)
        .rename("below")
        .reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=regional_region,
            scale=250,
            maxPixels=1e8,
            bestEffort=True,
        )
        .getInfo()
    )
    if not isinstance(pct_stats, dict) or pct_stats.get("below") is None:
        raise EarthEngineError(
            "Earth Engine returned no regional background statistics for percentile calculation."
        )
    return round(float(pct_stats["below"]) * 100.0, 1)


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

    location_label = site_name or "the selected location"
    return (
        f"Within {radius_km} km of {location_label}, SRTM 30 m elevation averages "
        f"{mean_elev:.1f} m (peaking at {max_elev:.1f} m) with an average slope of "
        f"{mean_slope:.1f} degrees, indicating {relief}. "
        f"This is satellite-derived screening information and not a ground topographic "
        f"survey or resource estimate."
    )


def build_iron_oxide_explanation(
    numbers: dict[str, float],
    radius_km: int,
    site_name: str | None = None,
) -> str:
    """Build a plain-language reading of Sentinel-2 iron oxide (B4/B2) metrics."""
    mean_val = numbers["mean"]
    max_val = numbers["max"]
    pct = numbers["regional_percentile"]

    if pct >= 75:
        level = "elevated ferric iron-oxide response relative to the surrounding region"
    elif pct >= 40:
        level = "moderate ferric iron-oxide response near the regional background"
    else:
        level = "low ferric iron-oxide response compared to the surrounding region"

    location_label = site_name or "the selected location"
    return (
        f"Within {radius_km} km of {location_label}, the cloud-masked Sentinel-2 iron-oxide "
        f"ratio (B4/B2) averages {mean_val:.2f} (max {max_val:.2f}), placing it at the "
        f"{pct:.1f}th regional percentile ({level}). "
        f"This index highlights weathered ferric iron staining best on bare, dry rock; "
        f"vegetation, snow, or soil cover can mask or distort surface mineral signals. "
        f"This is satellite screening information, not a resource estimate."
    )


def build_clay_alteration_explanation(
    numbers: dict[str, float],
    radius_km: int,
    site_name: str | None = None,
) -> str:
    """Build a plain-language reading of Sentinel-2 clay alteration (B11/B12) metrics."""
    mean_val = numbers["mean"]
    max_val = numbers["max"]
    pct = numbers["regional_percentile"]

    if pct >= 75:
        level = "elevated hydroxyl/clay alteration signal relative to the surrounding region"
    elif pct >= 40:
        level = "moderate hydroxyl/clay signal near the regional background"
    else:
        level = "low hydroxyl/clay signal compared to the surrounding region"

    location_label = site_name or "the selected location"
    return (
        f"Within {radius_km} km of {location_label}, the cloud-masked Sentinel-2 SWIR clay "
        f"alteration ratio (B11/B12) averages {mean_val:.2f} (max {max_val:.2f}), at the "
        f"{pct:.1f}th regional percentile ({level}). "
        f"Sentinel-2 20 m SWIR bands cannot distinguish specific clay species from carbonates "
        f"and work best on bare, dry ground; dense vegetation or snow reduces reliability. "
        f"This is satellite screening information, not a resource estimate."
    )


def build_ndvi_explanation(
    numbers: dict[str, float],
    radius_km: int,
    site_name: str | None = None,
) -> str:
    """Build a plain-language reading of Sentinel-2 NDVI and bare-ground exposure."""
    mean_val = numbers["mean"]
    veg_pct = numbers["vegetated_fraction"] * 100.0

    if numbers["vegetated_fraction"] < 0.15:
        cover = (
            "predominantly bare ground, which provides favorable exposure for "
            "surface mineral indices"
        )
    elif numbers["vegetated_fraction"] < 0.45:
        cover = (
            "mixed bare ground and vegetation, which may partially mask "
            "iron-oxide and clay alteration signals"
        )
    else:
        cover = (
            "substantial vegetation cover, which strongly masks surface rock spectra; "
            "prioritize terrain and geological reports over bare-rock mineral ratios"
        )

    location_label = site_name or "the selected location"
    return (
        f"Within {radius_km} km of {location_label}, cloud-masked Sentinel-2 NDVI averages "
        f"{mean_val:.3f} with {veg_pct:.1f}% vegetated area (NDVI > {VEGETATED_NDVI_THRESHOLD:.1f}), "
        f"indicating {cover}. "
        f"This is satellite screening information, not a ground land-cover or resource survey."
    )


def build_regional_anomaly_explanation(
    numbers: dict[str, float],
    radius_km: int,
    site_name: str | None = None,
) -> str:
    """Build a plain-language reading of the regional alteration anomaly z-score."""
    z_score = numbers["z_score"]
    pct = numbers["regional_percentile"]

    if z_score >= 1.5:
        contrast = "strong positive spectral contrast above the regional background"
    elif z_score >= 0.5:
        contrast = "mild positive spectral contrast above the regional background"
    elif z_score > -0.5:
        contrast = "values close to the regional background"
    else:
        contrast = "values below the regional background"

    location_label = site_name or "the selected location"
    return (
        f"Within {radius_km} km of {location_label}, the combined Sentinel-2 iron-oxide and "
        f"clay-alteration signal has a regional z-score of {z_score:+.2f} ({pct:.1f}th "
        f"regional percentile), indicating {contrast}. "
        f"Spectral contrast can also reflect lithology, soil moisture, vegetation, or snow "
        f"rather than mineralization. This is screening information, not a resource estimate."
    )


def _overlay_storage_path(
    site_id: str | None,
    analysis_type: str,
    radius_km: int,
    locality_id: str | None = None,
    *,
    lat: float | None = None,
    lon: float | None = None,
) -> str:
    """Storage key for an overlay PNG. Point analyses (no site) are namespaced by coordinate."""
    if site_id is None:
        lat_token = f"{lat:.4f}".replace("-", "m") if lat is not None else "na"
        lon_token = f"{lon:.4f}".replace("-", "m") if lon is not None else "na"
        return f"points/{lat_token}_{lon_token}/{analysis_type}_{radius_km}km.png"
    if locality_id:
        return f"{site_id}/{locality_id}_{analysis_type}_{radius_km}km.png"
    return f"{site_id}/{analysis_type}_{radius_km}km.png"


def compute_terrain_analysis(
    *,
    lat: float,
    lon: float,
    radius_km: int,
    site_id: str | None = None,
    site_name: str | None = None,
    locality_id: str | None = None,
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
        min_vis = max(0, int(numbers["elevation_mean_m"] - 500))
        max_vis = max(min_vis + 100, int(numbers["elevation_max_m"]))
        overlay = _try_build_overlay(
            image=dem,
            region=region,
            vis_params={"min": min_vis, "max": max_vis, "palette": TERRAIN_PALETTE},
            storage_path=_overlay_storage_path(
                site_id, "terrain", radius_km, locality_id, lat=lat, lon=lon
            ),
            legend={"label": "Elevation (m)", "min": min_vis, "max": max_vis},
            overlay_uploader=overlay_uploader,
        )

    return {
        "date_range": TERRAIN_DATE_RANGE,
        "numbers": numbers,
        "overlay": overlay,
        "explanation": build_terrain_explanation(numbers, radius_km, site_name),
    }


def compute_iron_oxide_analysis(
    *,
    lat: float,
    lon: float,
    radius_km: int,
    site_id: str | None = None,
    site_name: str | None = None,
    locality_id: str | None = None,
    overlay_uploader: Callable[[str, bytes], str | None] | None = None,
) -> dict:
    """Compute Sentinel-2 ferric iron-oxide ratio (B4/B2) and regional percentile."""
    initialize_earth_engine()

    try:
        point = ee.Geometry.Point([lon, lat])
        local_region = point.buffer(radius_km * 1000)
        regional_region = point.buffer(_regional_buffer_meters(radius_km))

        composite = _build_s2_composite(regional_region)
        b2 = composite.select("B2")
        iron = (
            composite.select("B4")
            .divide(b2)
            .updateMask(b2.gt(MIN_REFLECTANCE_DENOM))
            .rename("iron_oxide")
        )

        reducer = ee.Reducer.mean().combine(ee.Reducer.max(), sharedInputs=True)
        local_stats = iron.reduceRegion(
            reducer=reducer,
            geometry=local_region,
            scale=_local_scale_meters(radius_km),
            maxPixels=1e8,
            bestEffort=True,
        ).getInfo()
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine iron_oxide computation failed: {type(exc).__name__}"
        ) from exc

    if not isinstance(local_stats, dict):
        raise EarthEngineError("Earth Engine returned no iron_oxide statistics.")

    mean_val = local_stats.get("iron_oxide_mean")
    max_val = local_stats.get("iron_oxide_max")
    if mean_val is None or max_val is None:
        raise EarthEngineError(
            "No cloud-free Sentinel-2 pixels available for iron_oxide at this location."
        )

    try:
        regional_percentile = _compute_regional_percentile(
            iron, float(mean_val), regional_region
        )
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine iron_oxide regional percentile failed: {type(exc).__name__}"
        ) from exc

    numbers = {
        "mean": round(float(mean_val), 3),
        "max": round(float(max_val), 3),
        "regional_percentile": regional_percentile,
    }

    overlay = None
    if overlay_uploader is not None:
        overlay = _try_build_overlay(
            image=iron,
            region=local_region,
            vis_params={"min": 0.8, "max": 2.5, "palette": MINERAL_PALETTE},
            storage_path=_overlay_storage_path(
                site_id, "iron_oxide", radius_km, locality_id, lat=lat, lon=lon
            ),
            legend={"label": "Iron oxide index (B4/B2)", "min": 0.8, "max": 2.5},
            overlay_uploader=overlay_uploader,
        )

    return {
        "date_range": S2_DATE_RANGE,
        "numbers": numbers,
        "overlay": overlay,
        "explanation": build_iron_oxide_explanation(numbers, radius_km, site_name),
    }


def compute_clay_alteration_analysis(
    *,
    lat: float,
    lon: float,
    radius_km: int,
    site_id: str | None = None,
    site_name: str | None = None,
    locality_id: str | None = None,
    overlay_uploader: Callable[[str, bytes], str | None] | None = None,
) -> dict:
    """Compute Sentinel-2 SWIR clay/hydroxyl alteration ratio (B11/B12) and regional percentile."""
    initialize_earth_engine()

    try:
        point = ee.Geometry.Point([lon, lat])
        local_region = point.buffer(radius_km * 1000)
        regional_region = point.buffer(_regional_buffer_meters(radius_km))

        composite = _build_s2_composite(regional_region)
        b12 = composite.select("B12")
        clay = (
            composite.select("B11")
            .divide(b12)
            .updateMask(b12.gt(MIN_REFLECTANCE_DENOM))
            .rename("clay_alteration")
        )

        reducer = ee.Reducer.mean().combine(ee.Reducer.max(), sharedInputs=True)
        local_stats = clay.reduceRegion(
            reducer=reducer,
            geometry=local_region,
            scale=_local_scale_meters(radius_km),
            maxPixels=1e8,
            bestEffort=True,
        ).getInfo()
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine clay_alteration computation failed: {type(exc).__name__}"
        ) from exc

    if not isinstance(local_stats, dict):
        raise EarthEngineError("Earth Engine returned no clay_alteration statistics.")

    mean_val = local_stats.get("clay_alteration_mean")
    max_val = local_stats.get("clay_alteration_max")
    if mean_val is None or max_val is None:
        raise EarthEngineError(
            "No cloud-free Sentinel-2 pixels available for clay_alteration at this location."
        )

    try:
        regional_percentile = _compute_regional_percentile(
            clay, float(mean_val), regional_region
        )
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine clay_alteration regional percentile failed: {type(exc).__name__}"
        ) from exc

    numbers = {
        "mean": round(float(mean_val), 3),
        "max": round(float(max_val), 3),
        "regional_percentile": regional_percentile,
    }

    overlay = None
    if overlay_uploader is not None:
        overlay = _try_build_overlay(
            image=clay,
            region=local_region,
            vis_params={"min": 0.8, "max": 2.2, "palette": MINERAL_PALETTE},
            storage_path=_overlay_storage_path(
                site_id, "clay_alteration", radius_km, locality_id, lat=lat, lon=lon
            ),
            legend={"label": "Clay alteration index (B11/B12)", "min": 0.8, "max": 2.2},
            overlay_uploader=overlay_uploader,
        )

    return {
        "date_range": S2_DATE_RANGE,
        "numbers": numbers,
        "overlay": overlay,
        "explanation": build_clay_alteration_explanation(numbers, radius_km, site_name),
    }


def compute_ndvi_analysis(
    *,
    lat: float,
    lon: float,
    radius_km: int,
    site_id: str | None = None,
    site_name: str | None = None,
    locality_id: str | None = None,
    overlay_uploader: Callable[[str, bytes], str | None] | None = None,
) -> dict:
    """Compute cloud-masked Sentinel-2 NDVI mean and vegetated fraction (NDVI > 0.2)."""
    initialize_earth_engine()

    try:
        local_region = ee.Geometry.Point([lon, lat]).buffer(radius_km * 1000)
        composite = _build_s2_composite(local_region)
        ndvi = composite.normalizedDifference(["B8", "B4"]).rename("ndvi")
        vegetated = ndvi.gt(VEGETATED_NDVI_THRESHOLD).rename("vegetated")
        combined = ndvi.addBands(vegetated)

        stats = combined.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=local_region,
            scale=_local_scale_meters(radius_km),
            maxPixels=1e8,
            bestEffort=True,
        ).getInfo()
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine ndvi computation failed: {type(exc).__name__}"
        ) from exc

    if not isinstance(stats, dict):
        raise EarthEngineError("Earth Engine returned no NDVI statistics.")

    mean_val = stats.get("ndvi")
    veg_fraction = stats.get("vegetated")
    if mean_val is None or veg_fraction is None:
        raise EarthEngineError(
            "No cloud-free Sentinel-2 pixels available for ndvi at this location."
        )

    numbers = {
        "mean": round(float(mean_val), 3),
        "vegetated_fraction": round(float(veg_fraction), 3),
    }

    overlay = None
    if overlay_uploader is not None:
        overlay = _try_build_overlay(
            image=ndvi,
            region=local_region,
            vis_params={"min": -0.2, "max": 0.8, "palette": NDVI_PALETTE},
            storage_path=_overlay_storage_path(
                site_id, "ndvi", radius_km, locality_id, lat=lat, lon=lon
            ),
            legend={"label": "NDVI", "min": -0.2, "max": 0.8},
            overlay_uploader=overlay_uploader,
        )

    return {
        "date_range": S2_DATE_RANGE,
        "numbers": numbers,
        "overlay": overlay,
        "explanation": build_ndvi_explanation(numbers, radius_km, site_name),
    }


def compute_regional_anomaly_analysis(
    *,
    lat: float,
    lon: float,
    radius_km: int,
    site_id: str | None = None,
    site_name: str | None = None,
    locality_id: str | None = None,
    overlay_uploader: Callable[[str, bytes], str | None] | None = None,
) -> dict:
    """Compute regional spectral alteration anomaly z-score and regional percentile."""
    initialize_earth_engine()

    try:
        point = ee.Geometry.Point([lon, lat])
        local_region = point.buffer(radius_km * 1000)
        regional_region = point.buffer(_regional_buffer_meters(radius_km))

        composite = _build_s2_composite(regional_region)
        b2 = composite.select("B2")
        b12 = composite.select("B12")
        iron = composite.select("B4").divide(b2).updateMask(b2.gt(MIN_REFLECTANCE_DENOM))
        clay = composite.select("B11").divide(b12).updateMask(b12.gt(MIN_REFLECTANCE_DENOM))
        alteration = iron.add(clay).divide(2.0).rename("alteration")

        local_stats = alteration.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=local_region,
            scale=_local_scale_meters(radius_km),
            maxPixels=1e8,
            bestEffort=True,
        ).getInfo()

        regional_reducer = ee.Reducer.mean().combine(
            ee.Reducer.stdDev(), sharedInputs=True
        )
        regional_stats = alteration.reduceRegion(
            reducer=regional_reducer,
            geometry=regional_region,
            scale=250,
            maxPixels=1e8,
            bestEffort=True,
        ).getInfo()
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine regional_anomaly computation failed: {type(exc).__name__}"
        ) from exc

    if not isinstance(local_stats, dict) or not isinstance(regional_stats, dict):
        raise EarthEngineError("Earth Engine returned no regional_anomaly statistics.")

    local_mean = local_stats.get("alteration")
    regional_mean = regional_stats.get("alteration_mean")
    regional_std = regional_stats.get("alteration_stdDev")

    if local_mean is None or regional_mean is None or regional_std is None:
        raise EarthEngineError(
            "No cloud-free Sentinel-2 pixels available for regional_anomaly at this location."
        )

    regional_std_f = float(regional_std)
    if regional_std_f <= 1e-6:
        raise EarthEngineError(
            "Regional background variance is too small to compute a meaningful z-score."
        )

    local_mean_f = float(local_mean)
    regional_mean_f = float(regional_mean)
    z_score = round((local_mean_f - regional_mean_f) / regional_std_f, 2)

    try:
        regional_percentile = _compute_regional_percentile(
            alteration, local_mean_f, regional_region
        )
    except EarthEngineError:
        raise
    except Exception as exc:
        raise EarthEngineError(
            f"Earth Engine regional_anomaly percentile failed: {type(exc).__name__}"
        ) from exc

    numbers = {
        "z_score": z_score,
        "regional_percentile": regional_percentile,
    }

    overlay = None
    if overlay_uploader is not None:
        z_image = alteration.subtract(regional_mean_f).divide(regional_std_f)
        overlay = _try_build_overlay(
            image=z_image,
            region=local_region,
            vis_params={"min": -2.0, "max": 3.0, "palette": MINERAL_PALETTE},
            storage_path=_overlay_storage_path(
                site_id, "regional_anomaly", radius_km, locality_id, lat=lat, lon=lon
            ),
            legend={"label": "Regional alteration z-score", "min": -2.0, "max": 3.0},
            overlay_uploader=overlay_uploader,
        )

    return {
        "date_range": S2_DATE_RANGE,
        "numbers": numbers,
        "overlay": overlay,
        "explanation": build_regional_anomaly_explanation(numbers, radius_km, site_name),
    }


ANALYSIS_COMPUTERS: dict[str, Callable[..., dict]] = {
    "terrain": compute_terrain_analysis,
    "iron_oxide": compute_iron_oxide_analysis,
    "clay_alteration": compute_clay_alteration_analysis,
    "ndvi": compute_ndvi_analysis,
    "regional_anomaly": compute_regional_anomaly_analysis,
}


def compute_analysis(analysis_type: str, **kwargs) -> dict:
    """Dispatch an analysis_type to its corresponding Earth Engine computation."""
    compute_fn = ANALYSIS_COMPUTERS.get(analysis_type)
    if compute_fn is None:
        raise EarthEngineError(f"Unsupported analysis_type: {analysis_type}")
    return compute_fn(**kwargs)
