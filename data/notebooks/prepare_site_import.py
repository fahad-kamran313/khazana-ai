import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

INPUT = ROOT / "data/processed/priority_sites_template.csv"
OUTPUT = ROOT / "data/processed/mineral_sites_import_preview.json"

COMMODITIES = {
    "Copper-Gold": ("copper_gold", "metal"),
    "Iron": ("iron", "metal"),
    "Sulphur": ("sulphur", "industrial"),
    "Chromite": ("chromite", "metal"),
    "Lead-Zinc": ("lead_zinc", "metal"),
    "Salt": ("salt", "industrial"),
    "Coal": ("coal", "energy"),
    "Emerald": ("emerald", "gemstone"),
}

DEPOSIT_TYPES = {
    "PK001": "Porphyry copper-gold",
    "PK002": "Intrusive-hydrothermal copper-gold mineralization; broader classification unresolved",
    "PK003": "Iron occurrence; deposit type undetermined",
    "PK004": "Volcanic solfataric sulphur deposit",
    "PK005": "Podiform chromite in an ophiolite complex",
    "PK006": "Sedimentary exhalative (SEDEX)",
    "PK007": "Sedimentary evaporite salt deposit",
    "PK008": "IOCG classification as reported by source; independently unvalidated",
    "PK009": "Sedimentary lignite coal deposit",
    "PK010": "Tectonic-hydrothermal emerald deposit",
}

records = []
errors = []

with INPUT.open(encoding="utf-8-sig", newline="") as file:
    for row in csv.DictReader(file):

        site_id = row["site_id"].strip()
        commodity_name = row["primary_mineral"].strip()

        if commodity_name not in COMMODITIES:
            errors.append(f"{site_id}: Unknown commodity")
            continue

        commodity, commodity_group = COMMODITIES[commodity_name]

        lat_text = row["latitude"].strip()
        lon_text = row["longitude"].strip()

        if bool(lat_text) != bool(lon_text):
            errors.append(f"{site_id}: Incomplete coordinate pair")
            continue

        lat = float(lat_text) if lat_text else None
        lon = float(lon_text) if lon_text else None

        if lat is not None:
            if not 23 <= lat <= 38:
                errors.append(f"{site_id}: Latitude outside Pakistan bounds")

            if not 60 <= lon <= 78:
                errors.append(f"{site_id}: Longitude outside Pakistan bounds")

        summary = row["geological_summary"].strip()

        if site_id == "PK002":
            summary = (
                "Intrusive-hydrothermal copper-gold mineralization "
                "in Chagai District. The broader deposit classification "
                "remains unresolved. Coordinates sourced from the "
                "USGS mineral-deposit database."
            )

        records.append({
            "id": site_id,
            "name": row["site_name"].strip(),
            "commodity": commodity,
            "commodity_group": commodity_group,
            "deposit_type": DEPOSIT_TYPES[site_id],
            "status": None,
            "province": row["province"].strip(),
            "district": None,
            "lat": lat,
            "lon": lon,
            "location_precision": "area",
            "tier": 1,
            "verified": False,
            "data_origin": "curated",
            "summary": summary,
            "source_name": row["source_name"].strip(),
            "source_url": row["source_url"].strip(),
        })

if len(records) != 10:
    errors.append(f"Expected 10 records, found {len(records)}")

if errors:
    print("\nVALIDATION FAILED")
    for error in errors:
        print("-", error)
    raise SystemExit(1)

OUTPUT.write_text(
    json.dumps(records, indent=4, ensure_ascii=False),
    encoding="utf-8",
)

print("IMPORT PREVIEW CREATED")
print("Total records:", len(records))
print("Records with coordinates:", sum(r["lat"] is not None for r in records))
print("Records without coordinates:", sum(r["lat"] is None for r in records))
print("Verified records:", sum(r["verified"] for r in records))
print("Output:", OUTPUT)
print("\nNo database connection or upload was performed.")