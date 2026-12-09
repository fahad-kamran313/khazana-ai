import pandas as pd

file_path = "data/processed/usgs_pakistan_candidates.csv"

df = pd.read_csv(file_path)

print("\n========== COORDINATE ANOMALY REPORT ==========")

# Find identical coordinate groups
groups = df.groupby(["latitude", "longitude"])

anomalies = groups.filter(lambda group: len(group) > 1)

if anomalies.empty:
    print("No identical coordinate groups found.")
else:
    print("\nRecords sharing identical coordinates:")

    for (lat, lon), group in anomalies.groupby(
        ["latitude", "longitude"]
    ):
        print(f"\nCoordinates: {lat}, {lon}")

        print(
            group[
                ["DEP_ID", "SITE_NAME", "DEV_STAT", "CODE_LIST", "URL"]
            ].to_string(index=False)
        )

print("\n========== REPORT COMPLETE ==========")