from fastapi import FastAPI
from database import supabase

app = FastAPI(title="Khazana AI")
@app.get("/health")
def health():
    return {"status": "ok"}
@app.get("/sites")
def list_sites():
    result = (
        supabase.table("mineral_sites")
        .select(
            "id,name,commodity,commodity_group,deposit_type,status,"
            "province,district,lat,lon,location_precision,tier,verified,"
            "data_origin,summary,source_name,source_url,analyses(count)"
        )
        .order("id")
        .execute()
    )

    sites = result.data
    for site in sites:
        analysis_count = site.pop("analyses")[0]["count"]
        site["analyses_available"] = analysis_count > 0

    return sites
