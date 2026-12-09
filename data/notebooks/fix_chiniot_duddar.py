# data/notebooks/fix_chiniot_duddar.py
import shutil
import pandas as pd

path = "data/processed/priority_sites_template.csv"
shutil.copy(path, path.replace(".csv", "_backup_before_chiniot_duddar.csv"))

df = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8")

fixes = {
    "PK008": {  # Chiniot: qualify the IOCG label
        "geological_summary": (
            "Iron oxides (hematite and magnetite) in buried Precambrian basement "
            "beneath alluvium. The source reports an Iron Oxide-Copper-Gold (IOCG) "
            "classification, which has not yet been independently validated."
        ),
    },
    "PK006": {  # Duddar: source_name must match what source_url actually points to
        "source_name": "GSP - Metallogeny and Mineral Deposits of Pakistan (Kazmi and Abbas)",
    },
}

cols = ["site_id", "site_name", "geological_summary", "source_name", "source_url"]
for sid, changes in fixes.items():
    mask = df["site_id"] == sid
    assert mask.sum() == 1, f"{sid} not found exactly once"
    print(f"--- {sid} BEFORE ---")
    print(df.loc[mask, cols].T.to_string())
    for col, val in changes.items():
        df.loc[mask, col] = val
    print(f"--- {sid} AFTER ---")
    print(df.loc[mask, cols].T.to_string())

df.to_csv(path, index=False, encoding="utf-8")
print("Saved.")