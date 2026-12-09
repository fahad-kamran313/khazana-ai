import json
from types import SimpleNamespace

from demo_export import PNG_SIGNATURE, export_offline_demo_bundle


FAKE_PNG_BYTES = PNG_SIGNATURE + b"\x00\x00\x00\x0dIHDRmockpng"


class MockExportQuery:
    def __init__(self, rows: list[dict]):
        self._rows = list(rows)
        self._filters: list[tuple[str, object]] = []
        self._order_col: str | None = None
        self._order_desc = False

    def select(self, expr: str):
        return self

    def eq(self, column: str, value):
        self._filters.append((column, value))
        return self

    def order(self, column: str, desc: bool = False):
        self._order_col = column
        self._order_desc = desc
        return self

    def execute(self):
        rows = [
            dict(r)
            for r in self._rows
            if all(r.get(col) == val for col, val in self._filters)
        ]
        if self._order_col:
            rows.sort(key=lambda r: r.get(self._order_col, ""), reverse=self._order_desc)
        return SimpleNamespace(data=rows)


class MockExportSupabaseClient:
    def __init__(self, *, sites: list[dict], analyses: list[dict]):
        self._tables = {"mineral_sites": sites, "analyses": analyses}

    def table(self, name: str) -> MockExportQuery:
        return MockExportQuery(self._tables[name])


def test_export_offline_demo_bundle_writes_manifest_and_relative_pngs(tmp_path):
    mock_client = MockExportSupabaseClient(
        sites=[
            {
                "id": "PK001",
                "name": "Mock Reko Diq",
                "commodity": "copper_gold",
                "commodity_group": "metal",
                "deposit_type": "porphyry",
                "status": None,
                "province": "Balochistan",
                "district": "Chagai",
                "lat": 29.083333,
                "lon": 62.05,
                "location_precision": "area",
                "tier": 1,
                "verified": False,
                "data_origin": "curated",
                "summary": "Mock summary",
                "source_name": "Mock Source",
                "source_url": "https://example.org/reko-diq",
                "analyses": [{"count": 2}],
            },
            {
                "id": "PK003",
                "name": "Mock Nokkundi",
                "commodity": "iron",
                "commodity_group": "metal",
                "deposit_type": None,
                "status": None,
                "province": "Balochistan",
                "district": None,
                "lat": None,
                "lon": None,
                "location_precision": "area",
                "tier": 1,
                "verified": False,
                "data_origin": "curated",
                "summary": None,
                "source_name": "Mock Source",
                "source_url": "https://example.org/nokkundi",
                "analyses": [{"count": 0}],
            },
        ],
        analyses=[
            {
                "id": "a-terrain-10",
                "site_id": "PK001",
                "lat": 29.083333,
                "lon": 62.05,
                "analysis_type": "terrain",
                "radius_km": 10,
                "numbers": {
                    "elevation_mean_m": 950.0,
                    "elevation_max_m": 1200.0,
                    "slope_mean_deg": 3.5,
                },
                "overlay_url": "https://storage.example/overlays/PK001/terrain_10km.png",
                "bounds": {"south": 29.0, "west": 61.95, "north": 29.18, "east": 62.15},
                "legend": {"label": "Elevation (m)", "min": 450, "max": 1200},
                "explanation": "Terrain screening result.",
                "created_at": "2026-12-09T12:00:00Z",
            },
            {
                "id": "a-clay-10",
                "site_id": "PK001",
                "lat": 29.083333,
                "lon": 62.05,
                "analysis_type": "clay_alteration",
                "radius_km": 10,
                "numbers": {"mean": 1.1, "max": 1.5, "regional_percentile": 85.0},
                "overlay_url": "https://storage.example/overlays/PK001/broken_clay.png",
                "bounds": {"south": 29.0, "west": 61.95, "north": 29.18, "east": 62.15},
                "legend": {"label": "Clay alteration index (B11/B12)", "min": 0.8, "max": 2.2},
                "explanation": "Clay screening result.",
                "created_at": "2026-12-09T12:01:00Z",
            },
            {
                # Non-10 km radius must be excluded when radius_km=10
                "id": "a-terrain-25",
                "site_id": "PK001",
                "lat": 29.083333,
                "lon": 62.05,
                "analysis_type": "ndvi",
                "radius_km": 25,
                "numbers": {"mean": 0.05, "vegetated_fraction": 0.0},
                "overlay_url": None,
                "bounds": None,
                "legend": None,
                "explanation": "25km NDVI.",
                "created_at": "2026-12-09T12:02:00Z",
            },
        ],
    )

    def fake_downloader(url: str) -> bytes | None:
        if "broken_clay" in url:
            return None
        return FAKE_PNG_BYTES

    summary = export_offline_demo_bundle(
        mock_client,
        tmp_path,
        radius_km=10,
        downloader=fake_downloader,
    )

    assert summary == {"sites": 2, "analyses": 2, "overlays": 1}

    sites_json = json.loads((tmp_path / "sites.json").read_text(encoding="utf-8"))
    assert len(sites_json) == 2
    by_id = {s["id"]: s for s in sites_json}
    assert by_id["PK001"]["analyses_available"] is True
    assert by_id["PK003"]["analyses_available"] is False
    assert "analyses" not in by_id["PK001"]

    analyses_json = json.loads((tmp_path / "analyses.json").read_text(encoding="utf-8"))
    assert set(analyses_json.keys()) == {"PK001"}
    assert set(analyses_json["PK001"].keys()) == {"terrain", "clay_alteration"}

    terrain = analyses_json["PK001"]["terrain"]
    assert terrain["analysis_id"] == "a-terrain-10"
    assert terrain["cached"] is True
    assert terrain["overlay"]["image_url"] == "overlays/PK001_terrain.png"
    assert (tmp_path / "overlays" / "PK001_terrain.png").read_bytes() == FAKE_PNG_BYTES

    # Failed download falls back cleanly to overlay=None (no external Storage URLs)
    clay = analyses_json["PK001"]["clay_alteration"]
    assert clay["overlay"] is None
