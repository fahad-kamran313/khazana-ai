"""Pre-run batch script and offline demo bundle export."""

from __future__ import annotations

import json

import earth_engine
from conftest import LOCALITY_SOLA, SITE_MUSLIM_BAGH, SITE_REKO_DIQ, SITE_SWAT
from demo_export import PNG_SIGNATURE, export_offline_demo_bundle
from pre_run_analyses import pre_run_analyses

FAKE_PNG = PNG_SIGNATURE + b"\x00\x00\x00\x0dIHDRmockpng"


def test_pre_run_skips_missing_coords_computes_then_hits_cache(make_db):
    db = make_db(sites=[SITE_REKO_DIQ, {**SITE_SWAT, "lat": None, "lon": None}, SITE_MUSLIM_BAGH], localities=[LOCALITY_SOLA])
    calls = []

    def fake_terrain(**kw):
        calls.append(("terrain", kw["site_id"], kw.get("locality_id")))
        return {"date_range": "static", "numbers": {"elevation_mean_m": 1.0, "elevation_max_m": 2.0, "slope_mean_deg": 0.5}, "overlay": None, "explanation": "t"}

    def fake_ndvi(**kw):
        calls.append(("ndvi", kw["site_id"], kw.get("locality_id")))
        return {"date_range": earth_engine.S2_DATE_RANGE, "numbers": {"mean": 0.05, "vegetated_fraction": 0.0}, "overlay": None, "explanation": "n"}

    compute_map = {"terrain": fake_terrain, "ndvi": fake_ndvi}
    first = pre_run_analyses(db, analysis_types=["terrain", "ndvi"], radius_km=10, include_localities=True, compute_map=compute_map)
    assert first == {"computed": 4, "cached": 0, "skipped": 4, "failed": 0}
    assert ("terrain", "PK005", "MB001") in calls

    second = pre_run_analyses(db, analysis_types=["terrain", "ndvi"], radius_km=10, include_localities=True, compute_map=compute_map)
    assert second == {"computed": 0, "cached": 4, "skipped": 4, "failed": 0}
    assert len(calls) == 4

    dry = pre_run_analyses(db, analysis_types=["terrain"], radius_km=10, site_ids=["PK001"], dry_run=True, compute_map=compute_map)
    assert dry == {"computed": 0, "cached": 0, "skipped": 1, "failed": 0}


def test_export_offline_demo_bundle_writes_manifest_localities_and_relative_pngs(tmp_path, make_db):
    db = make_db(
        sites=[SITE_REKO_DIQ, SITE_MUSLIM_BAGH, SITE_SWAT],
        localities=[LOCALITY_SOLA],
        analyses=[
            {"id": "a-terrain-10", "site_id": "PK001", "locality_id": None, "lat": 29.083333, "lon": 62.05, "analysis_type": "terrain", "radius_km": 10,
             "numbers": {"elevation_mean_m": 950.0, "elevation_max_m": 1200.0, "slope_mean_deg": 3.5},
             "overlay_url": "https://storage.example/overlays/PK001/terrain_10km.png",
             "bounds": {"south": 29.0, "west": 61.95, "north": 29.18, "east": 62.15},
             "legend": {"label": "Elevation (m)", "min": 450, "max": 1200}, "explanation": "Terrain.", "created_at": "2026-12-09T12:00:00Z"},
            {"id": "a-clay-10", "site_id": "PK001", "locality_id": None, "lat": 29.083333, "lon": 62.05, "analysis_type": "clay_alteration", "radius_km": 10,
             "numbers": {"mean": 1.1, "max": 1.5, "regional_percentile": 85.0},
             "overlay_url": "https://storage.example/overlays/PK001/broken_clay.png",
             "bounds": {"south": 29.0, "west": 61.95, "north": 29.18, "east": 62.15},
             "legend": {"label": "Clay", "min": 0.8, "max": 2.2}, "explanation": "Clay.", "created_at": "2026-12-09T12:01:00Z"},
            {"id": "a-ndvi-25", "site_id": "PK001", "locality_id": None, "lat": 29.083333, "lon": 62.05, "analysis_type": "ndvi", "radius_km": 25,
             "numbers": {"mean": 0.05, "vegetated_fraction": 0.0}, "overlay_url": None, "bounds": None, "legend": None, "explanation": "25 km.", "created_at": "2026-12-09T12:02:00Z"},
            {"id": "a-loc", "site_id": "PK005", "locality_id": "MB001", "lat": 30.734367, "lon": 67.812117, "analysis_type": "terrain", "radius_km": 10,
             "numbers": {"elevation_mean_m": 1800.0, "elevation_max_m": 2400.0, "slope_mean_deg": 14.0}, "overlay_url": None, "bounds": None, "legend": None, "explanation": "Loc.", "created_at": "2026-12-09T12:03:00Z"},
            {"id": "a-point", "site_id": None, "locality_id": None, "lat": 29.5, "lon": 63.2, "analysis_type": "ndvi", "radius_km": 10,
             "numbers": {"mean": 0.1, "vegetated_fraction": 0.05}, "overlay_url": None, "bounds": None, "legend": None, "explanation": "Point.", "created_at": "2026-12-09T12:04:00Z"},
        ],
    )

    def fake_downloader(url: str):
        return None if "broken_clay" in url else FAKE_PNG

    summary = export_offline_demo_bundle(db, tmp_path, radius_km=10, downloader=fake_downloader)
    assert summary == {"sites": 3, "analyses": 3, "overlays": 1, "localities": 1}

    sites = {s["id"]: s for s in json.loads((tmp_path / "sites.json").read_text())}
    assert sites["PK001"]["analyses_available"] is True
    assert sites["PK005"]["analyses_available"] is True
    assert sites["PK010"]["analyses_available"] is False
    assert "analyses" not in sites["PK001"]

    analyses = json.loads((tmp_path / "analyses.json").read_text())
    assert set(analyses) == {"PK001", "PK005"}  # point analyses are not exported
    assert set(analyses["PK001"]) == {"terrain", "clay_alteration"}
    assert analyses["PK001"]["terrain"]["overlay"]["image_url"] == "overlays/PK001_terrain.png"
    assert (tmp_path / "overlays" / "PK001_terrain.png").read_bytes() == FAKE_PNG
    assert analyses["PK001"]["clay_alteration"]["overlay"] is None
    assert analyses["PK005"]["terrain"]["locality_id"] == "MB001"

    localities = json.loads((tmp_path / "localities.json").read_text())
    assert localities == {"PK005": [dict(LOCALITY_SOLA)]}
