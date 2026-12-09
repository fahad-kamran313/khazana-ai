from datetime import datetime, timezone
from types import SimpleNamespace
import uuid

from fastapi.testclient import TestClient

import earth_engine
import main
from pre_run_analyses import pre_run_analyses


class MockLocalityQuery:
    def __init__(self, db: dict, table_name: str):
        self._db = db
        self._table_name = table_name
        self._filters: list[tuple[str, object]] = []
        self._order_col: str | None = None
        self._limit: int | None = None
        self._upsert_row: dict | None = None
        self._on_conflict: list[str] = []

    def select(self, expr: str):
        return self

    def eq(self, column: str, value):
        self._filters.append((column, value))
        return self

    def order(self, column: str, desc: bool = False):
        self._order_col = column
        return self

    def limit(self, count: int):
        self._limit = count
        return self

    def upsert(self, row: dict, on_conflict: str = ""):
        self._upsert_row = dict(row)
        self._on_conflict = [c.strip() for c in on_conflict.split(",") if c.strip()]
        return self

    def execute(self):
        table = self._db[self._table_name]
        if self._upsert_row is not None:
            row = dict(self._upsert_row)
            existing_idx = None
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
            for r in table
            if all(r.get(col) == val for col, val in self._filters)
        ]
        if self._order_col:
            rows.sort(key=lambda r: r.get(self._order_col, ""))
        if self._limit is not None:
            rows = rows[: self._limit]
        return SimpleNamespace(data=rows)


class MockLocalitySupabaseClient:
    def __init__(self, *, sites: list[dict], localities: list[dict]):
        self.db = {
            "mineral_sites": [dict(s) for s in sites],
            "mineral_localities": [dict(loc) for loc in localities],
            "analyses": [],
        }

    def table(self, name: str) -> MockLocalityQuery:
        return MockLocalityQuery(self.db, name)


def test_overlay_storage_path_namespaces_localities():
    assert earth_engine._overlay_storage_path("PK001", "terrain", 10) == "PK001/terrain_10km.png"
    assert (
        earth_engine._overlay_storage_path("PK005", "terrain", 10, locality_id="PK005-L01")
        == "PK005/PK005-L01_terrain_10km.png"
    )


def test_post_analysis_with_locality_id_computes_and_caches(monkeypatch):
    mock_db = MockLocalitySupabaseClient(
        sites=[{"id": "PK005", "name": "Muslim Bagh", "lat": None, "lon": None}],
        localities=[
            {
                "id": "PK005-L01",
                "site_id": "PK005",
                "name": "Jang Tor Ghar - Sola",
                "lat": 30.82,
                "lon": 67.73,
            }
        ],
    )
    ee_calls = []

    def mock_terrain(**kwargs):
        ee_calls.append(kwargs)
        return {
            "date_range": "static",
            "numbers": {
                "elevation_mean_m": 1820.0,
                "elevation_max_m": 2410.0,
                "slope_mean_deg": 14.5,
            },
            "overlay": None,
            "explanation": "Mock locality terrain screening result.",
        }

    monkeypatch.setattr(main, "supabase", mock_db)
    monkeypatch.setattr(main, "compute_terrain_analysis", mock_terrain)

    client = TestClient(main.app)
    payload = {
        "site_id": "PK005",
        "locality_id": "PK005-L01",
        "lat": None,
        "lon": None,
        "analysis_type": "terrain",
        "radius_km": 10,
    }

    first = client.post("/analysis", json=payload)
    assert first.status_code == 200
    d1 = first.json()
    assert d1["cached"] is False
    assert d1["site_id"] == "PK005"
    assert d1["locality_id"] == "PK005-L01"
    assert d1["lat"] == 30.82
    assert d1["lon"] == 67.73
    assert len(ee_calls) == 1
    assert ee_calls[0]["locality_id"] == "PK005-L01"

    second = client.post("/analysis", json=payload)
    assert second.status_code == 200
    d2 = second.json()
    assert d2["cached"] is True
    assert d2["analysis_id"] == d1["analysis_id"]
    assert d2["locality_id"] == "PK005-L01"
    assert len(ee_calls) == 1

    # Unknown locality_id for valid site returns 404
    missing_loc = client.post(
        "/analysis",
        json={**payload, "locality_id": "PK005-L99"},
    )
    assert missing_loc.status_code == 404
    assert missing_loc.json()["code"] == "SITE_NOT_FOUND"

    # locality_id without site_id returns 422
    bad_req = client.post(
        "/analysis",
        json={
            "site_id": None,
            "locality_id": "PK005-L01",
            "lat": 30.82,
            "lon": 67.73,
            "analysis_type": "terrain",
            "radius_km": 10,
        },
    )
    assert bad_req.status_code == 422
    assert bad_req.json()["code"] == "INVALID_INPUT"


def test_pre_run_analyses_skips_missing_coords_computes_then_hits_cache():
    mock_db = MockLocalitySupabaseClient(
        sites=[
            {"id": "PK001", "name": "Reko Diq", "lat": 29.083333, "lon": 62.05},
            {"id": "PK003", "name": "Nokkundi", "lat": None, "lon": None},
            {"id": "PK005", "name": "Muslim Bagh", "lat": None, "lon": None},
        ],
        localities=[
            {
                "id": "PK005-L01",
                "site_id": "PK005",
                "name": "Jang Tor Ghar - Sola",
                "lat": 30.82,
                "lon": 67.73,
            }
        ],
    )

    calls = []

    def fake_terrain(**kwargs):
        calls.append(("terrain", kwargs["site_id"], kwargs.get("locality_id")))
        return {
            "date_range": "static",
            "numbers": {"elevation_mean_m": 1000.0, "elevation_max_m": 1300.0, "slope_mean_deg": 5.0},
            "overlay": None,
            "explanation": "Mock terrain.",
        }

    def fake_ndvi(**kwargs):
        calls.append(("ndvi", kwargs["site_id"], kwargs.get("locality_id")))
        return {
            "date_range": earth_engine.S2_DATE_RANGE,
            "numbers": {"mean": 0.05, "vegetated_fraction": 0.0},
            "overlay": None,
            "explanation": "Mock ndvi.",
        }

    compute_map = {"terrain": fake_terrain, "ndvi": fake_ndvi}

    # First run: PK003 & PK005 skipped (2 * 2 = 4), PK001 & PK005-L01 computed (2 * 2 = 4)
    first = pre_run_analyses(
        mock_db,
        analysis_types=["terrain", "ndvi"],
        radius_km=10,
        include_localities=True,
        compute_map=compute_map,
    )
    assert first == {"computed": 4, "cached": 0, "skipped": 4, "failed": 0}
    assert len(calls) == 4

    # Second run: all 4 targets hit cache without calling Earth Engine again
    second = pre_run_analyses(
        mock_db,
        analysis_types=["terrain", "ndvi"],
        radius_km=10,
        include_localities=True,
        compute_map=compute_map,
    )
    assert second == {"computed": 0, "cached": 4, "skipped": 4, "failed": 0}
    assert len(calls) == 4
