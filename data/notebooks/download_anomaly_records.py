import requests
from pathlib import Path

records = {
    "10068673": "Bauxite_Pakistan_1",
    "10110368": "Bauxite_Pakistan_2",
    "10090244": "Cape_Gadani"
}

output_dir = Path("data/raw/usgs/anomaly_records")
output_dir.mkdir(parents=True, exist_ok=True)

for dep_id, name in records.items():

    url = f"https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id={dep_id}"

    print(f"\nDownloading: {name}")

    try:
        response = requests.get(
            url,
            timeout=30,
            headers={"User-Agent": "KhazanaAI research project"}
        )

        print("HTTP status:", response.status_code)

        if response.status_code == 200:
            output_file = output_dir / f"{dep_id}_{name}.html"
            output_file.write_text(
                response.text,
                encoding="utf-8"
            )

            print("Saved:", output_file)
            print("File size:", len(response.text), "characters")

        else:
            print("Download unsuccessful.")

    except requests.RequestException as error:
        print("Error:", error)

print("\nINSPECTION DOWNLOAD COMPLETE")