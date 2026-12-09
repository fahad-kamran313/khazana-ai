import json
import geopandas as gpd
import pandas as pd
from shapely.geometry import Point

# File locations
usgs_file = "data/raw/usgs/mrds_pakistan_bbox.json"
boundary_file = "data/raw/pakistan/pakistan_adm0.geojson"

output_file = "data/processed/usgs_pakistan_candidates.csv"
excluded_file = "data/processed/usgs_outside_pakistan.csv"

print("\n========== KH​AZANA AI: USGS GEOGRAPHIC FILTER ==========")

# 1. Load original USGS records
with open(usgs_file, "r", encoding="utf-8-sig") as file:
    usgs_data = json.load(file)

features = usgs_data["features"]

print("USGS candidate records:", len(features))

# 2. Load Pakistan boundary
boundary = gpd.read_file(boundary_file)

if boundary.crs is None:
    raise ValueError("Pakistan boundary has no defined CRS.")

boundary = boundary.to_crs("EPSG:4326")

# Combine boundary polygons
pakistan_geometry = boundary.geometry.union_all()

print("Pakistan boundary loaded successfully.")

# 3. Check each USGS record
inside_records = []
outside_records = []

for feature in features:

    attributes = feature.get("attributes", {})
    geometry = feature.get("geometry")

    if not geometry:
        attributes["EXCLUSION_REASON"] = "Missing geometry"
        outside_records.append(attributes)
        continue

    longitude = geometry.get("x")
    latitude = geometry.get("y")

    if longitude is None or latitude is None:
        attributes["EXCLUSION_REASON"] = "Missing coordinates"
        outside_records.append(attributes)
        continue

    point = Point(longitude, latitude)

    attributes["longitude"] = longitude
    attributes["latitude"] = latitude

    if pakistan_geometry.covers(point):
        inside_records.append(attributes)
    else:
        attributes["EXCLUSION_REASON"] = "Outside Pakistan boundary"
        outside_records.append(attributes)

# 4. Convert results into DataFrames
inside_df = pd.DataFrame(inside_records)
outside_df = pd.DataFrame(outside_records)

# 5. Check duplicate deposit IDs
if not inside_df.empty:
    duplicate_ids = inside_df[
        inside_df.duplicated(subset=["DEP_ID"], keep=False)
    ]

    print("\nDuplicate deposit IDs:", len(duplicate_ids))

    if not duplicate_ids.empty:
        print(duplicate_ids[["DEP_ID", "SITE_NAME"]])

# 6. Save results
inside_df.to_csv(output_file, index=False)
outside_df.to_csv(excluded_file, index=False)

# 7. Display summary
print("\n========== FILTERING RESULTS ==========")

print("Original candidates:", len(features))
print("Inside Pakistan:", len(inside_df))
print("Outside / excluded:", len(outside_df))

print("\nPakistan records saved:", output_file)
print("Excluded records saved:", excluded_file)

print("\n========== FILTERING COMPLETE ==========")