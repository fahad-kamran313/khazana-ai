import geopandas as gpd
import pandas as pd
from shapely.geometry import Point

boundary_path = "data/raw/pakistan/pakistan_adm0.geojson"
locality_path = "data/processed/muslim_bagh_chromite_localities.csv"

boundary = gpd.read_file(boundary_path)
localities = pd.read_csv(locality_path)

print("PAKISTAN BOUNDARY CRS:", boundary.crs)

if boundary.crs is None:
    raise ValueError("Boundary CRS is missing. Cannot safely validate coordinates.")

points = gpd.GeoDataFrame(
    localities,
    geometry=[
        Point(lon, lat)
        for lon, lat in zip(localities["longitude"], localities["latitude"])
    ],
    crs="EPSG:4326"
)

points = points.to_crs(boundary.crs)

pakistan_polygon = boundary.geometry.union_all()

print("\n========== GEOGRAPHIC VALIDATION ==========")

for _, row in points.iterrows():
    result = pakistan_polygon.covers(row.geometry)

    print(f"\nLocality: {row['locality_id']} - {row['locality_name']}")
    print("Inside Pakistan reference boundary:", result)

print("\n===========================================")
