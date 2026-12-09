import requests
from pathlib import Path

records = [
    "10068673",
    "10110368",
    "10090244"
]

output_dir = Path("data/raw/usgs/anomaly_records/xml")
output_dir.mkdir(parents=True, exist_ok=True)

for dep_id in records:

    url = f"https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id={dep_id}&format=xml"

    print(f"\nRetrieving XML: {dep_id}")

    try:
        response = requests.get(url, timeout=30)

        print("HTTP:", response.status_code)
        print("Content type:", response.headers.get("Content-Type"))

        if response.status_code == 200:
            output_file = output_dir / f"{dep_id}.xml"
            output_file.write_bytes(response.content)

            print("Saved:", output_file)

    except requests.RequestException as error:
        print("Error:", error)

print("\nXML DOWNLOAD ATTEMPT COMPLETE")