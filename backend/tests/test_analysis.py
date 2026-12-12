"""HTTP and service tests for sites, localities and analyses (site, locality, point)."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

import earth_engine
import main
from conftest import (
    LOCALITY_SOLA,
    SITE_MUSLIM_BAGH,
    SITE_REKO_DIQ,
    SITE_SWAT,
    mock_terrain_result,
)

MOCK_METRICS_BY_TYPE = {
    "terrain": {"elevation_mean_m": 1024.5, "elevation_max_m": 1340.0, "slope_mean_deg": 4.2},
    "iron_oxide": {"mean": 1.625, "max": 2.41, "regional_percentile": 78.5},
    "clay_alteration": {"mean": 1.385, "max": 1.92, "regional_percentile": 71.2},
    "ndvi": {"mean": 0.084, "vegetated_fraction": 0.062},
    "regional_anomaly": {"z_score": 1.42, "regional_percentile": 89.4},
}

MOCK_OVERLAY = {
    "image_url": "https://mock.supabase.co/storage/v1/object/public/overlays/PK001/test.png",
    "bounds": {"south": 29.03, "west": 61.95, "north": 29.21, "east": 62.16},
    "legend": {"label": "Mock index", "min": 0.8, "max": 2.5},
}

EXPLANATION_BUILDERS = {
    "terrain": earth_engine.build_terrain_explanation,
    "iron_oxide": earth_engine.build_iron_oxide_explanation,
    "clay_alteration": earth_engine.build_clay_alteration_explanation,
    "ndvi": earth_engine.build_ndvi_explanation,
    "regional_anomaly": earth_engine.build_regional_anomaly_explanation,
}


def site_request(site_id: str, analysis_type: str = "terrain", radius_km: int = 10, **extra):
    return {"site_id": site_id, "lat": None, "lon": None, "analysis_type": analysis_type, "radius_km": radius_km, **extra}


def point_request(lat: float, lon: float, analysis_type: str = "terrain", radius_km: int = 10):
    return {"site_id": None, "lat": lat, "lon": lon, "analysis_type": analysis_type, "radius_km": radius_km}


# --------------------------------------------------------------------------------------
# Sites
# --------------------------------------------------------------------------------------


def test_health_reports_dependency_checks(make_db, client):
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    res = api.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["checks"]["database"] == "ok"
    assert set(body["checks"]) == {"database", "earth_engine", "llm", "overlay_storage"}


def test_list_sites_filters_text_search_and_flags(make_db, client):
    db = make_db(
        sites=[SITE_REKO_DIQ, SITE_SWAT, SITE_MUSLIM_BAGH],
        analyses=[{"id": "a1", "site_id": "PK001", "lat": 29.083333, "lon": 62.05, "analysis_type": "terrain", "radius_km": 10, "numbers": {}, "overlay_url": None, "bounds": None, "legend": None, "explanation": "x", "created_at": "2026-12-09T00:00:00Z"}],
    )
    api = client(db)

    all_sites = api.get("/sites").json()
    assert [s["id"] for s in all_sites] == ["PK001", "PK005", "PK010"]
    assert all_sites[0]["analyses_available"] is True
    assert all_sites[2]["analyses_available"] is False
    assert "analyses" not in all_sites[0]

    assert [s["id"] for s in api.get("/sites", params={"province": "Balochistan"}).json()] == ["PK001", "PK005"]
    assert [s["id"] for s in api.get("/sites", params={"commodity_group": "gemstone"}).json()] == ["PK010"]
    assert [s["id"] for s in api.get("/sites", params={"q": "reko"}).json()] == ["PK001"]
    assert [s["id"] for s in api.get("/sites", params={"q": "chagai"}).json()] == ["PK001"]
    assert [s["id"] for s in api.get("/sites", params={"bbox": "61,28,63,30"}).json()] == ["PK001"]

    assert api.get("/sites", params={"bbox": "bad"}).status_code == 422
    assert api.get("/sites", params={"province": "Mars"}).json()["code"] == "INVALID_INPUT"


def test_get_site_and_localities(make_db, client):
    api = client(make_db(sites=[SITE_MUSLIM_BAGH], localities=[LOCALITY_SOLA]))

    site = api.get("/sites/PK005")
    assert site.status_code == 200
    assert site.json()["lat"] is None
    assert site.json()["analyses_available"] is False

    assert api.get("/sites/PK999").status_code == 404
    assert api.get("/sites/PK999").json() == {"error": "Site not found", "code": "SITE_NOT_FOUND"}

    locs = api.get("/sites/PK005/localities")
    assert locs.status_code == 200
    assert len(locs.json()) == 1
    loc = locs.json()[0]
    assert loc["id"] == "MB001"
    assert loc["lat"] == pytest.approx(30.734367)
    assert loc["source_name"] == LOCALITY_SOLA["source_name"]
    assert api.get("/sites/PK999/localities").status_code == 404


# --------------------------------------------------------------------------------------
# POST /analysis validation
# --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "payload",
    [
        site_request("PK001", radius_km=15),
        site_request("PK001", analysis_type="magnetic"),
        {"site_id": "PK001", "lat": 29.0, "lon": 62.0, "analysis_type": "terrain", "radius_km": 10},
        {"site_id": None, "lat": None, "lon": None, "analysis_type": "terrain", "radius_km": 10},
        point_request(10.0, 62.0),
        {"site_id": None, "locality_id": "MB001", "lat": 30.8, "lon": 67.7, "analysis_type": "terrain", "radius_km": 10},
    ],
)
def test_analysis_validation_errors(make_db, client, payload):
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    res = api.post("/analysis", json=payload)
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"


def test_unknown_site_returns_404_without_calling_earth_engine(monkeypatch, make_db, client):
    api = client(make_db(sites=[]))
    calls = []
    monkeypatch.setattr(main, "compute_terrain_analysis", lambda **kw: calls.append(kw))
    res = api.post("/analysis", json=site_request("does-not-exist"))
    assert res.status_code == 404
    assert res.json() == {"error": "Site not found", "code": "SITE_NOT_FOUND"}
    assert calls == []


def test_site_without_coordinates_returns_422_without_calling_earth_engine(monkeypatch, make_db, client):
    api = client(make_db(sites=[SITE_MUSLIM_BAGH]))
    calls = []
    monkeypatch.setattr(main, "compute_terrain_analysis", lambda **kw: calls.append(kw))
    res = api.post("/analysis", json=site_request("PK005"))
    assert res.status_code == 422
    assert "coordinates" in res.json()["error"].lower()
    assert "localit" in res.json()["error"].lower()
    assert calls == []


# --------------------------------------------------------------------------------------
# Site analyses: compute, cache, read back
# --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "analysis_type,fn_attr,with_overlay",
    [
        ("terrain", "compute_terrain_analysis", False),
        ("iron_oxide", "compute_iron_oxide_analysis", True),
        ("clay_alteration", "compute_clay_alteration_analysis", True),
        ("ndvi", "compute_ndvi_analysis", True),
        ("regional_anomaly", "compute_regional_anomaly_analysis", True),
    ],
)
def test_site_analysis_computes_then_caches_for_every_type(
    monkeypatch, make_db, client, analysis_type, fn_attr, with_overlay
):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)
    calls = []

    def mock_compute(**kwargs):
        calls.append(kwargs)
        numbers = dict(MOCK_METRICS_BY_TYPE[analysis_type])
        return {
            "date_range": earth_engine.ANALYSIS_DATE_RANGES[analysis_type],
            "numbers": numbers,
            "overlay": dict(MOCK_OVERLAY) if with_overlay else None,
            "explanation": EXPLANATION_BUILDERS[analysis_type](numbers, kwargs["radius_km"], kwargs["site_name"]),
        }

    monkeypatch.setattr(main, fn_attr, mock_compute)
    body = site_request("PK001", analysis_type)

    first = api.post("/analysis", json=body)
    assert first.status_code == 200, first.text
    d1 = first.json()
    assert len(calls) == 1
    assert calls[0]["lat"] == SITE_REKO_DIQ["lat"]
    assert calls[0]["lon"] == SITE_REKO_DIQ["lon"]
    assert calls[0]["site_id"] == "PK001"
    assert calls[0]["site_name"] == "Reko Diq"
    assert d1["cached"] is False
    assert d1["site_id"] == "PK001"
    assert d1["locality_id"] is None
    assert d1["numbers"] == MOCK_METRICS_BY_TYPE[analysis_type]
    assert d1["overlay"] == (MOCK_OVERLAY if with_overlay else None)
    assert "screening information" in d1["explanation"]
    assert d1["analysis_id"] and d1["created_at"]

    second = api.post("/analysis", json=body)
    assert second.status_code == 200
    d2 = second.json()
    assert len(calls) == 1
    assert d2["cached"] is True
    assert d2["analysis_id"] == d1["analysis_id"]
    assert d2["numbers"] == d1["numbers"]

    listed = api.get("/sites/PK001/analyses")
    assert listed.status_code == 200
    assert listed.json() == [d2]
    assert api.get("/sites/PK001").json()["analyses_available"] is True


def test_site_analysis_overlay_uploads_to_configured_bucket(monkeypatch, make_db, client):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)
    monkeypatch.setenv("SUPABASE_OVERLAY_BUCKET", "overlays")
    received = {}

    def mock_compute(**kwargs):
        uploader = kwargs["overlay_uploader"]
        assert uploader is not None
        url = uploader("PK001/terrain_10km.png", b"\x89PNGmock")
        received["url"] = url
        return {
            "date_range": "static",
            "numbers": MOCK_METRICS_BY_TYPE["terrain"],
            "overlay": {"image_url": url, "bounds": MOCK_OVERLAY["bounds"], "legend": MOCK_OVERLAY["legend"]},
            "explanation": "Mock terrain screening information.",
        }

    monkeypatch.setattr(main, "compute_terrain_analysis", mock_compute)
    res = api.post("/analysis", json=site_request("PK001"))
    assert res.status_code == 200
    assert res.json()["overlay"]["image_url"] == received["url"]
    assert received["url"].endswith("/overlays/PK001/terrain_10km.png")
    assert "overlays/PK001/terrain_10km.png" in db.storage.files


def test_earth_engine_failure_returns_503_and_does_not_cache(monkeypatch, make_db, client):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)

    def failing(**kwargs):
        raise earth_engine.EarthEngineError("Simulated Earth Engine timeout")

    monkeypatch.setattr(main, "compute_iron_oxide_analysis", failing)
    res = api.post("/analysis", json=site_request("PK001", "iron_oxide"))
    assert res.status_code == 503
    assert res.json() == {"error": "Simulated Earth Engine timeout", "code": "ANALYSIS_FAILED"}
    assert db.db["analyses"] == []


# --------------------------------------------------------------------------------------
# Locality analyses
# --------------------------------------------------------------------------------------


def test_overlay_storage_paths():
    assert earth_engine._overlay_storage_path("PK001", "terrain", 10) == "PK001/terrain_10km.png"
    assert earth_engine._overlay_storage_path("PK005", "terrain", 10, locality_id="MB001") == "PK005/MB001_terrain_10km.png"
    assert earth_engine._overlay_storage_path(None, "ndvi", 25, lat=29.1, lon=62.05) == "points/29.1000_62.0500/ndvi_25km.png"


def test_locality_analysis_computes_caches_and_validates(monkeypatch, make_db, client):
    db = make_db(sites=[SITE_MUSLIM_BAGH], localities=[LOCALITY_SOLA])
    api = client(db)
    calls = []

    def mock_terrain(**kwargs):
        calls.append(kwargs)
        return mock_terrain_result()

    monkeypatch.setattr(main, "compute_terrain_analysis", mock_terrain)
    payload = site_request("PK005", locality_id="MB001")

    first = api.post("/analysis", json=payload)
    assert first.status_code == 200, first.text
    d1 = first.json()
    assert d1["cached"] is False
    assert d1["site_id"] == "PK005"
    assert d1["locality_id"] == "MB001"
    assert d1["lat"] == pytest.approx(LOCALITY_SOLA["lat"])
    assert calls[0]["locality_id"] == "MB001"
    assert calls[0]["site_name"] == "Muslim Bagh (Sola)"

    second = api.post("/analysis", json=payload)
    assert second.json()["cached"] is True
    assert second.json()["analysis_id"] == d1["analysis_id"]
    assert len(calls) == 1

    # GET /sites/{id}/analyses exposes the locality link so the UI can label it
    listed = api.get("/sites/PK005/analyses").json()
    assert listed[0]["locality_id"] == "MB001"
    assert api.get("/sites/PK005").json()["analyses_available"] is True

    missing = api.post("/analysis", json=site_request("PK005", locality_id="MB999"))
    assert missing.status_code == 404
    assert missing.json()["code"] == "SITE_NOT_FOUND"


# --------------------------------------------------------------------------------------
# Point analyses (arbitrary coordinate)
# --------------------------------------------------------------------------------------


def test_point_analysis_computes_caches_and_is_not_listed_under_sites(monkeypatch, make_db, client):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)
    calls = []

    def mock_terrain(**kwargs):
        calls.append(kwargs)
        return mock_terrain_result()

    monkeypatch.setattr(main, "compute_terrain_analysis", mock_terrain)
    body = point_request(29.12345678, 62.1)

    first = api.post("/analysis", json=body)
    assert first.status_code == 200, first.text
    d1 = first.json()
    assert d1["site_id"] is None
    assert d1["locality_id"] is None
    assert d1["lat"] == 29.1235  # rounded to 4 dp for a stable cache key
    assert d1["lon"] == 62.1
    assert d1["cached"] is False
    assert calls[0]["site_id"] is None
    assert calls[0]["site_name"] == "29.1235, 62.1000"

    second = api.post("/analysis", json=body)
    assert second.status_code == 200
    assert second.json()["cached"] is True
    assert second.json()["analysis_id"] == d1["analysis_id"]
    assert len(calls) == 1

    # A different radius is a different cache entry
    third = api.post("/analysis", json=point_request(29.12345678, 62.1, radius_km=25))
    assert third.json()["cached"] is False
    assert len(calls) == 2

    # Point rows never leak into a site's analyses list
    assert api.get("/sites/PK001/analyses").json() == []
    assert api.get("/sites/PK001").json()["analyses_available"] is False


def test_point_analysis_outside_pakistan_is_rejected(make_db, client):
    api = client(make_db(sites=[]))
    res = api.post("/analysis", json=point_request(45.0, 10.0))
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"


# --------------------------------------------------------------------------------------
# Earth Engine unit math (no network: ee objects are mocked)
# --------------------------------------------------------------------------------------

def test_compute_terrain_analysis_uses_lon_lat_order_and_rejects_missing_stats(monkeypatch):
    monkeypatch.setattr(earth_engine, "initialize_earth_engine", lambda: None)

    fake_point = MagicMock()
    fake_region = MagicMock()
    fake_point.buffer.return_value = fake_region

    fake_dem = MagicMock()
    fake_slope = MagicMock()
    fake_combined = MagicMock()
    fake_dem.select.return_value = fake_dem
    fake_slope.select.return_value = fake_slope
    fake_dem.addBands.return_value = fake_combined

    fake_combined.reduceRegion.return_value.getInfo.return_value = {
        "elevation_mean": 1200.456,
        "elevation_max": 1850.0,
        "slope_mean": 8.765,
    }

    fake_reducer = MagicMock()
    fake_reducer.combine.return_value = fake_reducer

    monkeypatch.setattr(earth_engine.ee.Geometry, "Point", MagicMock(return_value=fake_point))
    monkeypatch.setattr(earth_engine.ee, "Image", MagicMock(return_value=fake_dem))
    monkeypatch.setattr(earth_engine.ee.Terrain, "slope", MagicMock(return_value=fake_slope))
    monkeypatch.setattr(earth_engine.ee.Reducer, "mean", MagicMock(return_value=fake_reducer))
    monkeypatch.setattr(earth_engine.ee.Reducer, "max", MagicMock(return_value=fake_reducer))

    result = earth_engine.compute_terrain_analysis(
        lat=29.1234,
        lon=62.0567,
        radius_km=10,
        site_id="mock-site-1",
        site_name="Mock Site",
    )

    earth_engine.ee.Geometry.Point.assert_called_once_with([62.0567, 29.1234])
    fake_point.buffer.assert_called_once_with(10_000)
    earth_engine.ee.Image.assert_called_once_with("USGS/SRTMGL1_003")

    assert result["date_range"] == "static"
    assert result["numbers"] == {
        "elevation_mean_m": 1200.46,
        "elevation_max_m": 1850.0,
        "slope_mean_deg": 8.77,
    }
    assert result["overlay"] is None

    fake_combined.reduceRegion.return_value.getInfo.return_value = {
        "elevation_mean": None,
        "elevation_max": 1850.0,
        "slope_mean": 8.765,
    }
    with pytest.raises(earth_engine.EarthEngineError):
        earth_engine.compute_terrain_analysis(
            lat=29.1234,
            lon=62.0567,
            radius_km=10,
            site_id="mock-site-1",
        )


def test_iron_oxide_and_clay_alteration_unit_math_and_missing_data(monkeypatch):
    monkeypatch.setattr(earth_engine, "initialize_earth_engine", lambda: None)

    fake_point = MagicMock()
    fake_point.buffer.return_value = MagicMock()
    monkeypatch.setattr(earth_engine.ee.Geometry, "Point", MagicMock(return_value=fake_point))

    fake_composite = MagicMock()
    fake_band = MagicMock()
    fake_composite.select.return_value = fake_band
    fake_band.divide.return_value = fake_band
    fake_band.updateMask.return_value = fake_band
    fake_band.rename.return_value = fake_band
    monkeypatch.setattr(earth_engine, "_build_s2_composite", MagicMock(return_value=fake_composite))
    monkeypatch.setattr(earth_engine, "_compute_regional_percentile", MagicMock(return_value=82.4))

    fake_reducer = MagicMock()
    fake_reducer.combine.return_value = fake_reducer
    monkeypatch.setattr(earth_engine.ee.Reducer, "mean", MagicMock(return_value=fake_reducer))
    monkeypatch.setattr(earth_engine.ee.Reducer, "max", MagicMock(return_value=fake_reducer))

    # Iron oxide happy path
    fake_band.reduceRegion.return_value.getInfo.return_value = {
        "iron_oxide_mean": 1.7123,
        "iron_oxide_max": 2.8456,
    }
    iron_res = earth_engine.compute_iron_oxide_analysis(
        lat=29.1, lon=62.1, radius_km=10, site_id="mock-site-1", site_name="Mock Site"
    )
    earth_engine.ee.Geometry.Point.assert_called_with([62.1, 29.1])
    assert iron_res["date_range"] == earth_engine.S2_DATE_RANGE
    assert iron_res["numbers"] == {"mean": 1.712, "max": 2.846, "regional_percentile": 82.4}
    assert "bare, dry rock" in iron_res["explanation"]

    # Clay alteration happy path
    fake_band.reduceRegion.return_value.getInfo.return_value = {
        "clay_alteration_mean": 1.4444,
        "clay_alteration_max": 2.1111,
    }
    clay_res = earth_engine.compute_clay_alteration_analysis(
        lat=29.1, lon=62.1, radius_km=10, site_id="mock-site-1", site_name="Mock Site"
    )
    assert clay_res["date_range"] == earth_engine.S2_DATE_RANGE
    assert clay_res["numbers"] == {"mean": 1.444, "max": 2.111, "regional_percentile": 82.4}
    assert "carbonates" in clay_res["explanation"]

    # Missing cloud-free pixels must raise EarthEngineError
    fake_band.reduceRegion.return_value.getInfo.return_value = {
        "clay_alteration_mean": None,
        "clay_alteration_max": None,
    }
    with pytest.raises(earth_engine.EarthEngineError):
        earth_engine.compute_clay_alteration_analysis(
            lat=29.1, lon=62.1, radius_km=10, site_id="mock-site-1"
        )


def test_ndvi_unit_math_and_missing_data(monkeypatch):
    monkeypatch.setattr(earth_engine, "initialize_earth_engine", lambda: None)

    fake_point = MagicMock()
    fake_point.buffer.return_value = MagicMock()
    monkeypatch.setattr(earth_engine.ee.Geometry, "Point", MagicMock(return_value=fake_point))

    fake_composite = MagicMock()
    fake_ndvi = MagicMock()
    fake_veg = MagicMock()
    fake_combined = MagicMock()
    fake_composite.normalizedDifference.return_value.rename.return_value = fake_ndvi
    fake_ndvi.gt.return_value.rename.return_value = fake_veg
    fake_ndvi.addBands.return_value = fake_combined
    monkeypatch.setattr(earth_engine, "_build_s2_composite", MagicMock(return_value=fake_composite))
    monkeypatch.setattr(earth_engine.ee.Reducer, "mean", MagicMock(return_value=MagicMock()))

    fake_combined.reduceRegion.return_value.getInfo.return_value = {
        "ndvi": 0.3126,
        "vegetated": 0.5844,
    }
    res = earth_engine.compute_ndvi_analysis(
        lat=35.2, lon=72.4, radius_km=10, site_id="mock-site-1", site_name="Swat Mock"
    )
    fake_composite.normalizedDifference.assert_called_once_with(["B8", "B4"])
    assert res["numbers"] == {"mean": 0.313, "vegetated_fraction": 0.584}
    assert "substantial vegetation cover" in res["explanation"]

    fake_combined.reduceRegion.return_value.getInfo.return_value = {"ndvi": None, "vegetated": None}
    with pytest.raises(earth_engine.EarthEngineError):
        earth_engine.compute_ndvi_analysis(
            lat=35.2, lon=72.4, radius_km=10, site_id="mock-site-1"
        )


def test_regional_anomaly_unit_math_and_zero_std_guard(monkeypatch):
    monkeypatch.setattr(earth_engine, "initialize_earth_engine", lambda: None)

    fake_point = MagicMock()
    fake_point.buffer.return_value = MagicMock()
    monkeypatch.setattr(earth_engine.ee.Geometry, "Point", MagicMock(return_value=fake_point))

    fake_composite = MagicMock()
    fake_band = MagicMock()
    fake_composite.select.return_value = fake_band
    fake_band.divide.return_value = fake_band
    fake_band.updateMask.return_value = fake_band
    fake_band.add.return_value = fake_band
    fake_band.rename.return_value = fake_band
    monkeypatch.setattr(earth_engine, "_build_s2_composite", MagicMock(return_value=fake_composite))
    monkeypatch.setattr(earth_engine, "_compute_regional_percentile", MagicMock(return_value=91.3))

    fake_reducer = MagicMock()
    fake_reducer.combine.return_value = fake_reducer
    monkeypatch.setattr(earth_engine.ee.Reducer, "mean", MagicMock(return_value=fake_reducer))
    monkeypatch.setattr(earth_engine.ee.Reducer, "stdDev", MagicMock(return_value=fake_reducer))

    fake_band.reduceRegion.return_value.getInfo.side_effect = [
        {"alteration": 1.65},
        {"alteration_mean": 1.35, "alteration_stdDev": 0.20},
    ]
    res = earth_engine.compute_regional_anomaly_analysis(
        lat=29.1, lon=62.1, radius_km=10, site_id="mock-site-1", site_name="Mock Site"
    )
    assert res["numbers"] == {"z_score": 1.5, "regional_percentile": 91.3}
    assert "strong positive spectral contrast" in res["explanation"]

    # Zero regional stdDev must raise EarthEngineError
    fake_band.reduceRegion.return_value.getInfo.side_effect = [
        {"alteration": 1.5},
        {"alteration_mean": 1.5, "alteration_stdDev": 0.0},
    ]
    with pytest.raises(earth_engine.EarthEngineError):
        earth_engine.compute_regional_anomaly_analysis(
            lat=29.1, lon=62.1, radius_km=10, site_id="mock-site-1"
        )


def test_rate_limiter_returns_429_after_the_per_minute_budget(make_db, client, monkeypatch):
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    monkeypatch.setattr(main, "compute_terrain_analysis", lambda **kw: mock_terrain_result())
    limit = main._limiter._limits["/analysis"]
    for _ in range(limit):
        assert api.post("/analysis", json=site_request("PK001")).status_code == 200
    blocked = api.post("/analysis", json=site_request("PK001"))
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"
    assert "Retry-After" in blocked.headers
    assert api.get("/sites").status_code == 200  # GET is never limited


def test_list_analyses_returns_every_site_at_one_radius_without_points(make_db, client):
    def row(row_id, site_id, radius_km, created_at):
        return {
            "id": row_id, "site_id": site_id, "locality_id": None, "lat": 29.0, "lon": 62.0,
            "analysis_type": "terrain", "radius_km": radius_km, "numbers": {}, "overlay_url": None,
            "bounds": None, "legend": None, "explanation": "x", "created_at": created_at,
        }

    api = client(
        make_db(
            sites=[SITE_REKO_DIQ, SITE_SWAT],
            analyses=[
                row("old", "PK001", 10, "2026-12-09T00:00:00Z"),
                row("new", "PK010", 10, "2026-12-10T00:00:00Z"),
                row("wide", "PK001", 25, "2026-12-10T00:00:00Z"),
                row("point", None, 10, "2026-12-10T00:00:00Z"),
            ],
        )
    )
    assert [a["analysis_id"] for a in api.get("/analyses").json()] == ["new", "old"]
    assert [a["analysis_id"] for a in api.get("/analyses?radius_km=25").json()] == ["wide"]
    assert api.get("/analyses?radius_km=7").status_code == 422


def test_rate_limit_key_ignores_forged_forwarded_entries():
    from rate_limit import client_key_for

    request = MagicMock()
    request.headers = {"x-forwarded-for": "1.1.1.1, 203.0.113.7"}
    assert client_key_for(request) == "203.0.113.7"


def test_earth_engine_uses_the_attached_service_account_on_cloud_run(monkeypatch):
    for key in ("EE_PRIVATE_KEY_FILE", "GOOGLE_APPLICATION_CREDENTIALS"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("EE_PROJECT", "demo-project")
    monkeypatch.setenv("K_SERVICE", "khazana-api")
    monkeypatch.setattr(earth_engine, "_ee_initialized", False)
    credentials, initialize = MagicMock(), MagicMock()
    monkeypatch.setattr(earth_engine.google.auth, "default", lambda scopes: (credentials, None))
    monkeypatch.setattr(earth_engine.ee, "Initialize", initialize)
    earth_engine.initialize_earth_engine()
    initialize.assert_called_once_with(credentials=credentials, project="demo-project")
