import pandas as pd

file_path = "data/processed/usgs_pakistan_candidates.csv"

df = pd.read_csv(file_path)

print("\n========== KH​AZANA AI: DATASET INSPECTION ==========")

# Basic statistics
print("\nTOTAL RECORDS:", len(df))

# Development status
print("\n--- DEVELOPMENT STATUS ---")
print(df["DEV_STAT"].value_counts(dropna=False))

# Commodity codes
print("\n--- COMMODITY CODES ---")
print(df["CODE_LIST"].value_counts(dropna=False).head(20))

# Missing values
print("\n--- MISSING VALUES ---")
print(df.isnull().sum())

# Duplicate site names
print("\n--- DUPLICATE SITE NAMES ---")
duplicates = df[df.duplicated(subset=["SITE_NAME"], keep=False)]

if duplicates.empty:
    print("No duplicate site names.")
else:
    print(duplicates[["DEP_ID", "SITE_NAME"]].to_string(index=False))

# Display all records
print("\n--- ALL PAKISTAN CANDIDATES ---")

columns = [
    "DEP_ID",
    "SITE_NAME",
    "DEV_STAT",
    "CODE_LIST",
    "Grade",
    "latitude",
    "longitude"
]

print(df[columns].to_string(index=False))

print("\n========== INSPECTION COMPLETE ==========")