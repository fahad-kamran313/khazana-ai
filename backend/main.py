import os
from typing import Literal

from fastapi import FastAPI, Query
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, model_validator

from analysis_service import run_site_analysis
from chat_service import run_chat
from database import settings, supabase
from earth_engine import (
    compute_clay_alteration_analysis,
    compute_iron_oxide_analysis,
    compute_ndvi_analysis,
    compute_regional_anomaly_analysis,
    compute_terrain_analysis,
)
from llm_provider import LLMProviderError, get_llm_provider

app = FastAPI(title="Khazana AI")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
@app.exception_handler(RequestValidationError)
async def handle_invalid_input(request, exc):
    issue = exc.errors()[0]
    field = issue["loc"][-1]
    return JSONResponse(
        status_code=422,
        content={
            "error": f"{field}: {issue['msg']}",
            "code": "INVALID_INPUT",
        },
    )
@app.get("/health")
def health():
    return {"status": "ok"}
@app.get("/sites")
def list_sites(
    province: Literal[
        "Balochistan", "Punjab", "Sindh", "Khyber Pakhtunkhwa",
        "Gilgit-Baltistan", "Azad Kashmir",
    ] | None = None,
    commodity: Literal[
        "copper_gold", "iron", "chromite", "lead_zinc", "rare_earth",
        "antimony", "tungsten", "tin", "uranium", "sulphur", "salt",
        "gypsum", "limestone", "barite", "phosphate", "magnesite",
        "granite", "marble", "coal", "emerald", "ruby", "aquamarine",
        "peridot", "other",
    ] | None = None,
    commodity_group: Literal["metal", "industrial", "energy", "gemstone"] | None = None,
    tier: int | None = Query(default=None, ge=1, le=3),
    bbox: str | None = None,
):
    query = (
        supabase.table("mineral_sites")
        .select(
            "id,name,commodity,commodity_group,deposit_type,status,"
            "province,district,lat,lon,location_precision,tier,verified,"
            "data_origin,summary,source_name,source_url,analyses(count)"
        )
        .order("id")
    )
    if province is not None:
        query = query.eq("province", province)
    if commodity_group is not None:
        query = query.eq("commodity_group", commodity_group)
    if commodity is not None:
        query = query.eq("commodity", commodity)
    if tier is not None:
        query = query.eq("tier", tier)
    if bbox is not None:
        try:
            west, south, east, north = map(float, bbox.split(","))
            if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
                raise ValueError
        except ValueError:
            return JSONResponse(
                status_code=422,
                content={
                    "error": "bbox must contain west,south,east,north in valid coordinate order",
                    "code": "INVALID_INPUT",
                },
            )

        query = query.gte("lon", west).lte("lon", east)
        query = query.gte("lat", south).lte("lat", north)
    result = query.execute()
    sites = result.data
    for site in sites:
        analysis_count = site.pop("analyses")[0]["count"]
        site["analyses_available"] = analysis_count > 0

    return sites
@app.get("/sites/{site_id}")
def get_site(site_id: str):
    result = (
        supabase.table("mineral_sites")
        .select(
            "id,name,commodity,commodity_group,deposit_type,status,"
            "province,district,lat,lon,location_precision,tier,verified,"
            "data_origin,summary,source_name,source_url,analyses(count)"
        )
        .eq("id", site_id)
        .limit(1)
        .execute()
    )

    if not result.data:
        return JSONResponse(
            status_code=404,
            content={"error": "Site not found", "code": "SITE_NOT_FOUND"},
        )

    site = result.data[0]
    site["analyses_available"] = site.pop("analyses")[0]["count"] > 0
    return site
@app.get("/sites/{site_id}/analyses")
def get_site_analyses(site_id: str):
    result = (
        supabase.table("mineral_sites")
        .select(
            "id,analyses(analysis_id:id,site_id,lat,lon,analysis_type,"
            "radius_km,numbers,overlay_url,bounds,legend,explanation,created_at)"
        )
        .eq("id", site_id)
        .limit(1)
        .execute()
    )

    if not result.data:
        return JSONResponse(
            status_code=404,
            content={"error": "Site not found", "code": "SITE_NOT_FOUND"},
        )

    analyses = result.data[0]["analyses"]
    for analysis in analyses:
        image_url = analysis.pop("overlay_url")
        bounds = analysis.pop("bounds")
        legend = analysis.pop("legend")
        analysis["overlay"] = (
            {"image_url": image_url, "bounds": bounds, "legend": legend}
            if image_url else None
        )
        analysis["cached"] = True

    return analyses


class AnalysisRequest(BaseModel):
    site_id: str | None = None
    locality_id: str | None = None
    lat: float | None = None
    lon: float | None = None
    analysis_type: Literal[
        "iron_oxide", "clay_alteration", "terrain", "ndvi", "regional_anomaly"
    ]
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
            cleaned = self.site_id.strip()
            if not cleaned:
                raise ValueError("site_id must not be empty")
            self.site_id = cleaned
        else:
            if self.lat is None or self.lon is None:
                raise ValueError("Both lat and lon are required when site_id is null")
            if not (23 <= self.lat <= 38 and 60 <= self.lon <= 78):
                raise ValueError(
                    "Coordinates must be inside Pakistan bounds (lat 23..38, lon 60..78)"
                )

        return self


@app.post("/analysis")
def create_analysis(payload: AnalysisRequest):
    if payload.site_id is None:
        return JSONResponse(
            status_code=503,
            content={
                "error": (
                    "Unmapped lat/lon analysis is not implemented yet; "
                    "provide a site_id in this milestone."
                ),
                "code": "ANALYSIS_FAILED",
            },
        )

    compute_map = {
        "terrain": compute_terrain_analysis,
        "iron_oxide": compute_iron_oxide_analysis,
        "clay_alteration": compute_clay_alteration_analysis,
        "ndvi": compute_ndvi_analysis,
        "regional_anomaly": compute_regional_anomaly_analysis,
    }
    overlay_bucket = (
        settings.get("SUPABASE_OVERLAY_BUCKET")
        or os.environ.get("SUPABASE_OVERLAY_BUCKET")
        or None
    )
    status_code, body = run_site_analysis(
        supabase,
        site_id=payload.site_id,
        analysis_type=payload.analysis_type,
        radius_km=payload.radius_km,
        locality_id=payload.locality_id,
        compute_fn=compute_map[payload.analysis_type],
        overlay_bucket=overlay_bucket,
    )
    if status_code != 200:
        return JSONResponse(status_code=status_code, content=body)
    return body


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
def post_chat(payload: ChatRequest):
    compute_map = {
        "terrain": compute_terrain_analysis,
        "iron_oxide": compute_iron_oxide_analysis,
        "clay_alteration": compute_clay_alteration_analysis,
        "ndvi": compute_ndvi_analysis,
        "regional_anomaly": compute_regional_anomaly_analysis,
    }
    overlay_bucket = (
        settings.get("SUPABASE_OVERLAY_BUCKET")
        or os.environ.get("SUPABASE_OVERLAY_BUCKET")
        or None
    )

    try:
        provider = get_llm_provider()
    except LLMProviderError as exc:
        return JSONResponse(
            status_code=503,
            content={"error": str(exc), "code": "LLM_UNAVAILABLE"},
        )

    status_code, body = run_chat(
        supabase,
        session_id=payload.session_id,
        site_id=payload.site_id,
        message=payload.message,
        provider=provider,
        overlay_bucket=overlay_bucket,
        compute_map=compute_map,
    )
    if status_code != 200:
        return JSONResponse(status_code=status_code, content=body)
    return body
