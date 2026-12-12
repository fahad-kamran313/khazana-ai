"""Shared fixtures. No test here reaches Supabase, Earth Engine or an LLM."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import config
import main
from mock_supabase import MockSupabaseClient

SITE_REKO_DIQ = {
    "id": "PK001",
    "name": "Reko Diq",
    "commodity": "copper_gold",
    "commodity_group": "metal",
    "deposit_type": "Porphyry copper-gold",
    "status": "development",
    "province": "Balochistan",
    "district": "Chagai",
    "lat": 29.083333,
    "lon": 62.05,
    "location_precision": "area",
    "tier": 1,
    "verified": True,
    "data_origin": "curated",
    "summary": "Porphyry copper-gold system in the Chagai volcanic arc.",
    "source_name": "Reko Diq Technical Report (Mock)",
    "source_url": "https://example.org/reko-diq",
}

SITE_SWAT = {
    "id": "PK010",
    "name": "Swat Emerald Area",
    "commodity": "emerald",
    "commodity_group": "gemstone",
    "deposit_type": None,
    "status": "occurrence",
    "province": "Khyber Pakhtunkhwa",
    "district": "Swat",
    "lat": 34.7717,
    "lon": 72.3602,
    "location_precision": "area",
    "tier": 3,
    "verified": False,
    "data_origin": "usgs",
    "summary": None,
    "source_name": None,
    "source_url": None,
}

SITE_MUSLIM_BAGH = {
    "id": "PK005",
    "name": "Muslim Bagh",
    "commodity": "chromite",
    "commodity_group": "metal",
    "deposit_type": "Podiform chromite in an ophiolite complex",
    "status": None,
    "province": "Balochistan",
    "district": "Killa Saifullah",
    "lat": None,
    "lon": None,
    "location_precision": "area",
    "tier": 1,
    "verified": False,
    "data_origin": "curated",
    "summary": "Chromite in the Muslim Bagh ophiolite.",
    "source_name": "Kakar et al. (2013) (Mock)",
    "source_url": "https://example.org/muslim-bagh",
}

LOCALITY_SOLA = {
    "id": "MB001",
    "site_id": "PK005",
    "name": "Sola",
    "massif": "Jang Tor Ghar",
    "locality_type": "Chromite mine area",
    "lat": 30.734367,
    "lon": 67.812117,
    "location_precision": "area",
    "geological_summary": "Chromite mines in dunite.",
    "source_name": "Kakar et al. (2013) (Mock)",
    "source_url": "https://example.org/muslim-bagh",
    "confidence": "Source-reported field-photo location",
    "limitations": "Not a surveyed deposit boundary.",
}

DOCUMENT_CHAGAI = {
    "id": 101,
    "title": "Chagai Porphyry Belt Reconnaissance (Mock)",
    "file_name": "mock_chagai_report.pdf",
    "page": 12,
    "site_id": "PK001",
    "source_name": "USGS Publications Warehouse (Mock)",
    "source_url": "https://pubs.usgs.gov/mock-chagai-belt",
    "text": "Hydrothermal clay and iron-oxide alteration halos occur across the Chagai arc.",
}


def mock_terrain_result(**kwargs):
    return {
        "date_range": "static",
        "numbers": {"elevation_mean_m": 1024.5, "elevation_max_m": 1340.0, "slope_mean_deg": 4.2},
        "overlay": None,
        "explanation": "Mock terrain screening information.",
    }


@pytest.fixture(autouse=True)
def _ignore_local_settings(monkeypatch):
    """Tests must not see a developer's real keys from backend/.env or the shell."""
    monkeypatch.setattr(config, "_file_settings", {})
    for line in (Path(__file__).parent.parent / ".env.example").read_text().splitlines():
        key, separator, _ = line.partition("=")
        if separator and not key.startswith("#"):
            monkeypatch.delenv(key, raising=False)


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    main._limiter.reset()
    yield
    main._limiter.reset()


@pytest.fixture
def make_db():
    def _make(**kwargs) -> MockSupabaseClient:
        return MockSupabaseClient(**kwargs)

    return _make


@pytest.fixture
def client(monkeypatch):
    """TestClient factory bound to a mock database: ``client(db)``."""

    def _bind(db: MockSupabaseClient) -> TestClient:
        monkeypatch.setattr(main, "supabase", db)
        return TestClient(main.app, raise_server_exceptions=False)

    return _bind
