from fastapi.middleware.cors import CORSMiddleware
from typing import Literal
from fastapi import FastAPI, Query
from database import supabase
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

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
