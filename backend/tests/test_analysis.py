from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
import uuid

from fastapi.testclient import TestClient
import pytest

import earth_engine
import main


# Clearly labeled local-only mock site fixture (never written to shared Supabase).
MOCK_SITE = {
    "id": "mock-site-1",
    "name": "Mock Mineral Site (Local Test Only)",
    "lat": 29.1234,
    "lon": 62.0567,
}

# Clearly labeled local-only mock metrics per analysis_type (never written to shared Supabase).
MOCK_METRICS_BY_TYPE = {
    "terrain": {
        "elevation_mean_m": 1024.5,
        "elevation_max_m": 1340.0,
        "slope_mean_deg": 4.2,
    },
    "iron_oxide": {
        "mean": 1.625,
        "max": 2.41,
        "regional_percentile": 78.5,
    },
    "clay_alteration": {
        "mean": 1.385,
        "max": 1.92,
        "regional_percentile": 71.2,
    },
    "ndvi": {
        "mean": 0.084,
        "vegetated_fraction": 0.062,
    },
    "regional_anomaly": {
        "z_score": 1.42,
        "regional_percentile": 89.4,
    },
}

MOCK_OVERLAY = {
    "image_url": "https://example.supabase.co/storage/v1/object/public/overlays/mock-site-1/test.png",
    "bounds": {"south": 29.03, "west": 61.95, "north": 29.21, "east": 62.16},
    "legend": {"label": "Mock index", "min": 0.8, "max": 2.5},
}


class MockSupabaseQuery:
    """In-memory mock of the subset of Supabase query builder calls used by main.py."""

    def __init__(self, db: dict, table_name: str):
        self._db = db
        self._table_name = table_name
        self._select_expr: str | None = None
        self._filters: list[tuple[str, object]] = []
        self._limit: int | None = None
        self._upsert_row: dict | None = None
        self._on_conflict: list[str] = []

    def select(self, expr: str):
        self._select_expr = expr
        return self

    def eq(self, column: str, value):
        self._filters.append((column, value))
        return self

    def limit(self, count: int):
        self._limit = count
        return self

    def upsert(self, row: dict, on_conflict: str = ""):
        self._upsert_row = dict(row)
        self._on_conflict = [c.strip() for c in on_conflict.split(",") if c.strip()]
        return self

    def execute(self):
        if self._upsert_row is not None:
            table = self._db[self._table_name]
            row = dict(self._upsert_row)
            existing_idx = None
            if self._on_conflict:
                for idx, candidate in enumerate(table):
                    if all(candidate.get(k) == row.get(k) for k in self._on_conflict):
                        existing_idx = idx
                        break

            if existing_idx is not None:
                merged = {**table[existing_idx], **row}
                table[existing_idx] = merged
                return SimpleNamespace(data=[dict(merged)])

            row.setdefault("id", str(uuid.uuid4()))
            row.setdefault(
                "created_at",
                datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            )
            table.append(row)
            return SimpleNamespace(data=[dict(row)])

        rows = [
            dict(r)
            for r in self._db[self._table_name]
            if all(r.get(col) == val for col, val in self._filters)
        ]

        if (
            self._table_name == "mineral_sites"
            and self._select_expr
            and "analyses(" in self._select_expr
        ):
            for site in rows:
                site_analyses = []
                for item in self._db["analyses"]:
                    if item.get("site_id") == site["id"]:
                        site_analyses.append(
                            {
                                "analysis_id": item["id"],
                                "site_id": item["site_id"],
                                "lat": item["lat"],
                                "lon": item["lon"],
                                "analysis_type": item["analysis_type"],
                                "radius_km": item["radius_km"],
                                "numbers": item["numbers"],
                                "overlay_url": item["overlay_url"],
                                "bounds": item["bounds"],
                                "legend": item["legend"],
                                "explanation": item["explanation"],
                                "created_at": item["created_at"],
                            }
                        )
                site["analyses"] = site_analyses

        if self._limit is not None:
            rows = rows[: self._limit]

        return SimpleNamespace(data=rows)


class MockSupabaseClient:
    """In-memory mock Supabase client so tests never touch the shared database."""

    def __init__(self, sites: list[dict] | None = None):
        self.db = {
            "mineral_sites": [dict(s) for s in (sites or [])],
            "analyses": [],
        }

    def table(self, name: str) -> MockSupabaseQuery:
        return MockSupabaseQuery(self.db, name)


def test_validation_errors_follow_v4():
    client = TestClient(main.app)

    # Invalid radius_km
    res = client.post(
        "/analysis",
        json={
            "site_id": "mock-site-1",
            "lat": None,
            "lon": None,
            "analysis_type": "terrain",
            "radius_km": 15,
        },
    )
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"

    # Invalid analysis_type
    res = client.post(
        "/analysis",
        json={
            "site_id": "mock-site-1",
            "lat": None,
            "lon": None,
            "analysis_type": "magnetic",
            "radius_km": 10,
        },
    )
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"

    # Both site_id and lat/lon provided
    res = client.post(
        "/analysis",
        json={
            "site_id": "mock-site-1",
            "lat": 29.0,
            "lon": 62.0,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"

    # Neither site_id nor lat/lon provided
    res = client.post(
        "/analysis",
        json={
            "site_id": None,
            "lat": None,
            "lon": None,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"

    # Out-of-bounds Pakistan coordinates
    res = client.post(
        "/analysis",
        json={
            "site_id": None,
            "lat": 10.0,
            "lon": 62.0,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"


def test_unimplemented_unmapped_coords_returns_v4_error():
    client = TestClient(main.app)

    res = client.post(
        "/analysis",
        json={
            "site_id": None,
            "lat": 29.1,
            "lon": 62.1,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )
    assert res.status_code == 503
    assert res.json()["code"] == "ANALYSIS_FAILED"


def test_unknown_site_returns_404_without_calling_earth_engine(monkeypatch):
    mock_db = MockSupabaseClient(sites=[])
    ee_calls = []

    def fake_compute(**kwargs):
        ee_calls.append(kwargs)
        raise AssertionError("Earth Engine should not be called for unknown sites")

    monkeypatch.setattr(main, "supabase", mock_db)
    monkeypatch.setattr(main, "compute_terrain_analysis", fake_compute)

    client = TestClient(main.app)
    res = client.post(
        "/analysis",
        json={
            "site_id": "does-not-exist",
            "lat": None,
            "lon": None,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )

    assert res.status_code == 404
    assert res.json() == {"error": "Site not found", "code": "SITE_NOT_FOUND"}
    assert ee_calls == []


def test_missing_coordinates_site_returns_422_without_calling_earth_engine(monkeypatch):
    site_without_coords = {
        "id": "PK003",
        "name": "Mock Nokkundi (No Coords)",
        "lat": None,
        "lon": None,
    }
    mock_db = MockSupabaseClient(sites=[site_without_coords])
    ee_calls = []

    def fake_compute(**kwargs):
        ee_calls.append(kwargs)
        raise AssertionError("Earth Engine should not be called when site coordinates are null")

    monkeypatch.setattr(main, "supabase", mock_db)
    monkeypatch.setattr(main, "compute_terrain_analysis", fake_compute)

    client = TestClient(main.app)
    res = client.post(
        "/analysis",
        json={
            "site_id": "PK003",
            "lat": None,
            "lon": None,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )

    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"
    assert "coordinates" in res.json()["error"].lower()
    assert ee_calls == []


@pytest.mark.parametrize(
    "analysis_type,fn_attr,expected_keys,with_overlay",
    [
        (
            "terrain",
            "compute_terrain_analysis",
            {"elevation_mean_m", "elevation_max_m", "slope_mean_deg"},
            False,
        ),
        (
            "iron_oxide",
            "compute_iron_oxide_analysis",
            {"mean", "max", "regional_percentile"},
            True,
        ),
        (
            "clay_alteration",
            "compute_clay_alteration_analysis",
            {"mean", "max", "regional_percentile"},
            True,
        ),
        (
            "ndvi",
            "compute_ndvi_analysis",
            {"mean", "vegetated_fraction"},
            True,
        ),
        (
            "regional_anomaly",
            "compute_regional_anomaly_analysis",
            {"z_score", "regional_percentile"},
            True,
        ),
    ],
)
def test_fresh_computation_cache_hit_and_get_site_analyses_for_all_types(
    monkeypatch, analysis_type, fn_attr, expected_keys, with_overlay
):
    mock_db = MockSupabaseClient(sites=[MOCK_SITE])
    ee_calls = []

    explanation_builders = {
        "terrain": earth_engine.build_terrain_explanation,
        "iron_oxide": earth_engine.build_iron_oxide_explanation,
        "clay_alteration": earth_engine.build_clay_alteration_explanation,
        "ndvi": earth_engine.build_ndvi_explanation,
        "regional_anomaly": earth_engine.build_regional_anomaly_explanation,
    }

    def mock_compute(**kwargs):
        ee_calls.append(kwargs)
        numbers = dict(MOCK_METRICS_BY_TYPE[analysis_type])
        return {
            "date_range": earth_engine.ANALYSIS_DATE_RANGES[analysis_type],
            "numbers": numbers,
            "overlay": dict(MOCK_OVERLAY) if with_overlay else None,
            "explanation": explanation_builders[analysis_type](
                numbers, kwargs["radius_km"], kwargs["site_name"]
            ),
        }

    monkeypatch.setattr(main, "supabase", mock_db)
    monkeypatch.setattr(main, fn_attr, mock_compute)

    client = TestClient(main.app)
    request_body = {
        "site_id": MOCK_SITE["id"],
        "lat": None,
        "lon": None,
        "analysis_type": analysis_type,
        "radius_km": 10,
    }

    # 1. Fresh computation (cache miss)
    first = client.post("/analysis", json=request_body)
    assert first.status_code == 200
    first_data = first.json()

    assert len(ee_calls) == 1
    assert ee_calls[0]["lat"] == MOCK_SITE["lat"]
    assert ee_calls[0]["lon"] == MOCK_SITE["lon"]
    assert ee_calls[0]["radius_km"] == 10

    assert first_data["cached"] is False
    assert first_data["site_id"] == MOCK_SITE["id"]
    assert first_data["lat"] == MOCK_SITE["lat"]
    assert first_data["lon"] == MOCK_SITE["lon"]
    assert first_data["analysis_type"] == analysis_type
    assert first_data["radius_km"] == 10
    assert set(first_data["numbers"].keys()) == expected_keys
    assert first_data["numbers"] == MOCK_METRICS_BY_TYPE[analysis_type]
    assert first_data["overlay"] == (MOCK_OVERLAY if with_overlay else None)
    assert "screening information" in first_data["explanation"]
    assert first_data["analysis_id"]
    assert first_data["created_at"]

    # 2. Repeated request uses Supabase cache without calling Earth Engine again
    second = client.post("/analysis", json=request_body)
    assert second.status_code == 200
    second_data = second.json()

    assert len(ee_calls) == 1
    assert second_data["cached"] is True
    assert second_data["analysis_id"] == first_data["analysis_id"]
    assert second_data["numbers"] == first_data["numbers"]
    assert second_data["overlay"] == first_data["overlay"]
    assert second_data["explanation"] == first_data["explanation"]
    assert second_data["created_at"] == first_data["created_at"]

    # 3. Saved result is readable through GET /sites/{id}/analyses in the same shape
    fetched = client.get(f"/sites/{MOCK_SITE['id']}/analyses")
    assert fetched.status_code == 200
    items = fetched.json()
    assert len(items) == 1
    assert items[0] == second_data


def test_earth_engine_failure_returns_503_and_does_not_cache(monkeypatch):
    mock_db = MockSupabaseClient(sites=[MOCK_SITE])

    def failing_compute(**kwargs):
        raise earth_engine.EarthEngineError("Simulated Earth Engine timeout")

    monkeypatch.setattr(main, "supabase", mock_db)
    monkeypatch.setattr(main, "compute_iron_oxide_analysis", failing_compute)

    client = TestClient(main.app)
    res = client.post(
        "/analysis",
        json={
            "site_id": MOCK_SITE["id"],
            "lat": None,
            "lon": None,
            "analysis_type": "iron_oxide",
            "radius_km": 10,
        },
    )

    assert res.status_code == 503
    assert res.json()["code"] == "ANALYSIS_FAILED"
    assert mock_db.db["analyses"] == []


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
