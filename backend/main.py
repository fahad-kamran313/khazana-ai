"""Khazana AI HTTP API (FastAPI).

Endpoints
---------
GET  /health                       liveness plus dependency checks
GET  /sites                        list sites with optional filters
GET  /sites/{site_id}              one site
GET  /sites/{site_id}/analyses     cached analyses for a site
GET  /sites/{site_id}/localities   localities (sub-sites) for a site
GET  /analyses                     cached analyses for every site (map layers)
POST /analysis                     run or fetch a satellite analysis (site, locality or point)
POST /chat                         one agent turn
GET  /chat/{session_id}            stored messages for a session

POST /analysis and the /chat endpoints need a signed-in Firebase user (see auth.py).
Every error body is ``{"error": str, "code": str}``.
"""

from __future__ import annotations

import logging
from functools import partial
from typing import Literal

from fastapi import Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, model_validator

from analysis_service import (
    ANALYSIS_SELECT_COLUMNS,
    fetch_site_localities,
    format_analysis_row,
    is_within_pakistan,
    run_point_analysis,
    run_site_analysis,
)
from auth import AuthError, User, require_user
from chat_service import get_session_messages, run_chat
from config import get_int_setting, get_list_setting, get_setting
from database import ConfigurationError, settings, supabase  # noqa: F401 - settings kept for compat
from earth_engine import (
    compute_clay_alteration_analysis,
    compute_iron_oxide_analysis,
    compute_ndvi_analysis,
    compute_regional_anomaly_analysis,
    compute_terrain_analysis,
)
from llm_provider import LLMProviderError, get_llm_provider, llm_is_configured
from rate_limit import SlidingWindowLimiter, rate_limit_middleware

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("khazana")

Province = Literal[
    "Balochistan", "Punjab", "Sindh", "Khyber Pakhtunkhwa", "Gilgit-Baltistan", "Azad Kashmir"
]
Commodity = Literal[
    "copper_gold", "iron", "chromite", "lead_zinc", "rare_earth", "antimony", "tungsten", "tin",
    "uranium", "sulphur", "salt", "gypsum", "limestone", "barite", "phosphate", "magnesite",
    "granite", "marble", "coal", "emerald", "ruby", "aquamarine", "peridot", "other",
]
CommodityGroup = Literal["metal", "industrial", "energy", "gemstone"]
AnalysisType = Literal["iron_oxide", "clay_alteration", "terrain", "ndvi", "regional_anomaly"]

SITE_COLUMNS = (
    "id,name,commodity,commodity_group,deposit_type,status,"
    "province,district,lat,lon,location_precision,tier,verified,"
    "data_origin,summary,source_name,source_url,analyses(count)"
)

DEFAULT_CORS_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]

app = FastAPI(title="Khazana AI", version="1.0.0")
_limiter = SlidingWindowLimiter(
    {
        "/analysis": get_int_setting("RATE_LIMIT_ANALYSIS_PER_MINUTE", 20, minimum=1, maximum=1000),
        "/chat": get_int_setting("RATE_LIMIT_CHAT_PER_MINUTE", 30, minimum=1, maximum=1000),
    }
)
app.middleware("http")(partial(rate_limit_middleware, limiter=_limiter))
# Added last so it wraps the limiter: browsers can only read a 429 that carries CORS headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_list_setting("CORS_ORIGINS", DEFAULT_CORS_ORIGINS),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
    expose_headers=["Retry-After"],
)


def _error(status: int, message: str, code: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message, "code": code})


def _compute_map() -> dict:
    # Looked up at call time so tests can monkeypatch the compute functions on this module.
    return {
        "terrain": compute_terrain_analysis,
        "iron_oxide": compute_iron_oxide_analysis,
        "clay_alteration": compute_clay_alteration_analysis,
        "ndvi": compute_ndvi_analysis,
        "regional_anomaly": compute_regional_anomaly_analysis,
    }


def _overlay_bucket() -> str | None:
    return get_setting("SUPABASE_OVERLAY_BUCKET")


def _site_with_flags(site: dict) -> dict:
    meta = site.pop("analyses", None)
    count = 0
    if isinstance(meta, list) and meta and isinstance(meta[0], dict):
        count = int(meta[0].get("count", 0))
    site["analyses_available"] = count > 0
    return site


# ----------------------------------------------------------------------------------------
# Error handling
# ----------------------------------------------------------------------------------------


@app.exception_handler(RequestValidationError)
async def handle_invalid_input(_request: Request, exc: RequestValidationError):
    issue = exc.errors()[0] if exc.errors() else {"loc": (), "msg": "Invalid request"}
    loc = [str(part) for part in issue.get("loc", ()) if part != "body"]
    field = loc[-1] if loc else "request"
    return _error(422, f"{field}: {issue.get('msg', 'invalid value')}", "INVALID_INPUT")


@app.exception_handler(AuthError)
async def handle_auth_error(_request: Request, exc: AuthError):
    return _error(exc.status, exc.message, exc.code)


@app.exception_handler(ConfigurationError)
async def handle_configuration_error(_request: Request, exc: ConfigurationError):
    return _error(503, str(exc), "INTERNAL_ERROR")


@app.exception_handler(Exception)
async def handle_unexpected_error(_request: Request, exc: Exception):
    logger.exception("Unhandled error: %s", type(exc).__name__)
    return _error(500, "Unexpected server error", "INTERNAL_ERROR")


# ----------------------------------------------------------------------------------------
# Health
# ----------------------------------------------------------------------------------------


@app.get("/health")
def health():
    checks = {
        "database": "unknown",
        "earth_engine": "configured"
        if (get_setting("EE_PROJECT") or get_setting("EE_PRIVATE_KEY_FILE"))
        else "not_configured",
        "llm": "configured" if llm_is_configured() else "not_configured",
        "overlay_storage": "configured" if _overlay_bucket() else "not_configured",
    }
    try:
        supabase.table("mineral_sites").select("id").limit(1).execute()
        checks["database"] = "ok"
    except Exception as exc:  # noqa: BLE001
        logger.warning("Health check database failure: %s", type(exc).__name__)
        checks["database"] = "error"

    status = "ok" if checks["database"] == "ok" else "degraded"
    return {"status": status, "checks": checks}


# ----------------------------------------------------------------------------------------
# Sites
# ----------------------------------------------------------------------------------------


@app.get("/sites")
def list_sites(
    province: Province | None = None,
    commodity: Commodity | None = None,
    commodity_group: CommodityGroup | None = None,
    tier: int | None = Query(default=None, ge=1, le=3),
    bbox: str | None = None,
    q: str | None = Query(default=None, max_length=80, description="Free-text name/district search"),
):
    query = supabase.table("mineral_sites").select(SITE_COLUMNS).order("id")
    if province is not None:
        query = query.eq("province", province)
    if commodity_group is not None:
        query = query.eq("commodity_group", commodity_group)
    if commodity is not None:
        query = query.eq("commodity", commodity)
    if tier is not None:
        query = query.eq("tier", tier)
    if q:
        safe = "".join(ch for ch in q if ch not in ",()*%\\").strip()
        if safe:
            pattern = f"*{safe}*"
            query = query.or_(f"name.ilike.{pattern},district.ilike.{pattern},id.ilike.{pattern}")
    if bbox is not None:
        try:
            west, south, east, north = map(float, bbox.split(","))
            if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
                raise ValueError
        except ValueError:
            return _error(
                422, "bbox must contain west,south,east,north in valid coordinate order", "INVALID_INPUT"
            )
        query = query.gte("lon", west).lte("lon", east).gte("lat", south).lte("lat", north)

    return [_site_with_flags(site) for site in (query.execute().data or [])]


@app.get("/sites/{site_id}")
def get_site(site_id: str):
    result = supabase.table("mineral_sites").select(SITE_COLUMNS).eq("id", site_id).limit(1).execute()
    if not result.data:
        return _error(404, "Site not found", "SITE_NOT_FOUND")
    return _site_with_flags(result.data[0])


@app.get("/sites/{site_id}/analyses")
def get_site_analyses(site_id: str):
    site = supabase.table("mineral_sites").select("id").eq("id", site_id).limit(1).execute()
    if not site.data:
        return _error(404, "Site not found", "SITE_NOT_FOUND")
    rows = (
        supabase.table("analyses")
        .select(ANALYSIS_SELECT_COLUMNS)
        .eq("site_id", site_id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return [format_analysis_row(row, cached=True) for row in rows]


@app.get("/sites/{site_id}/localities")
def get_site_localities(site_id: str):
    status_code, body = fetch_site_localities(supabase, site_id)
    if status_code != 200:
        return JSONResponse(status_code=status_code, content=body)
    return body


# ----------------------------------------------------------------------------------------
# Analysis
# ----------------------------------------------------------------------------------------


@app.get("/analyses")
def list_analyses(radius_km: int = 10):
    """Cached analyses for every site at one radius, newest first. Used to draw map layers."""
    if radius_km not in (5, 10, 25):
        return _error(422, "radius_km must be 5, 10 or 25", "INVALID_INPUT")
    rows = (
        supabase.table("analyses")
        .select(ANALYSIS_SELECT_COLUMNS)
        .not_.is_("site_id", "null")
        .eq("radius_km", radius_km)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return [format_analysis_row(row, cached=True) for row in rows]


class AnalysisRequest(BaseModel):
    site_id: str | None = None
    locality_id: str | None = None
    lat: float | None = None
    lon: float | None = None
    analysis_type: AnalysisType
    radius_km: Literal[5, 10, 25] = 10

    @model_validator(mode="after")
    def validate_target(self):
        has_site = self.site_id is not None
        has_coords = self.lat is not None or self.lon is not None

        if has_site and has_coords:
            raise ValueError("Provide either site_id or lat/lon, not both")
        if not has_site and not has_coords:
            raise ValueError("Provide either site_id or both lat and lon")

        if self.locality_id is not None:
            cleaned_loc = self.locality_id.strip()
            if not cleaned_loc:
                raise ValueError("locality_id must not be empty when provided")
            if not has_site:
                raise ValueError("locality_id requires site_id")
            self.locality_id = cleaned_loc

        if has_site:
            cleaned = (self.site_id or "").strip()
            if not cleaned:
                raise ValueError("site_id must not be empty")
            self.site_id = cleaned
        else:
            if self.lat is None or self.lon is None:
                raise ValueError("Both lat and lon are required when site_id is null")
            if not is_within_pakistan(self.lat, self.lon):
                raise ValueError("Coordinates must be inside Pakistan bounds (lat 23..38, lon 60..78)")
        return self


@app.post("/analysis")
def create_analysis(payload: AnalysisRequest, _user: User | None = Depends(require_user)):
    compute_fn = _compute_map()[payload.analysis_type]
    if payload.site_id is not None:
        status_code, body = run_site_analysis(
            supabase,
            site_id=payload.site_id,
            analysis_type=payload.analysis_type,
            radius_km=payload.radius_km,
            locality_id=payload.locality_id,
            compute_fn=compute_fn,
            overlay_bucket=_overlay_bucket(),
        )
    else:
        status_code, body = run_point_analysis(
            supabase,
            lat=float(payload.lat),  # type: ignore[arg-type]
            lon=float(payload.lon),  # type: ignore[arg-type]
            analysis_type=payload.analysis_type,
            radius_km=payload.radius_km,
            compute_fn=compute_fn,
            overlay_bucket=_overlay_bucket(),
        )
    if status_code != 200:
        return JSONResponse(status_code=status_code, content=body)
    return body


# ----------------------------------------------------------------------------------------
# Chat
# ----------------------------------------------------------------------------------------


class ChatRequest(BaseModel):
    session_id: str
    site_id: str | None = None
    message: str

    @model_validator(mode="after")
    def validate_chat_input(self):
        self.session_id = self.session_id.strip()
        if not self.session_id:
            raise ValueError("session_id must not be empty")
        if len(self.session_id) > 128:
            raise ValueError("session_id must be 128 characters or fewer")

        if self.site_id is not None:
            cleaned_site_id = self.site_id.strip()
            if not cleaned_site_id:
                raise ValueError("site_id must not be empty when provided")
            self.site_id = cleaned_site_id

        self.message = self.message.strip()
        if not self.message:
            raise ValueError("message must not be empty")
        if len(self.message) > 2000:
            raise ValueError("message must be 2000 characters or fewer")
        return self


@app.post("/chat")
def post_chat(payload: ChatRequest, user: User | None = Depends(require_user)):
    try:
        provider = get_llm_provider()
    except LLMProviderError as exc:
        return _error(503, str(exc), "LLM_UNAVAILABLE")

    status_code, body = run_chat(
        supabase,
        session_id=payload.session_id,
        site_id=payload.site_id,
        user_id=user.uid if user else None,
        message=payload.message,
        provider=provider,
        overlay_bucket=_overlay_bucket(),
        compute_map=_compute_map(),
    )
    if status_code != 200:
        return JSONResponse(status_code=status_code, content=body)
    return body


@app.get("/chat/{session_id}")
def get_chat_history(session_id: str, user: User | None = Depends(require_user)):
    cleaned = session_id.strip()
    if not cleaned or len(cleaned) > 128:
        return _error(422, "session_id must be 1 to 128 characters", "INVALID_INPUT")
    return {"session_id": cleaned, "messages": get_session_messages(supabase, cleaned, user_id=user.uid if user else None)}
