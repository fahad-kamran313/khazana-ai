import xml.etree.ElementTree as ET
from pathlib import Path

input_dir = Path("data/raw/usgs/anomaly_records/xml")
output_dir = Path("data/raw/usgs/anomaly_records/xml")

for xml_file in input_dir.glob("*.xml"):

    print("\n" + "=" * 70)
    print("RECORD:", xml_file.name)
    print("=" * 70)

    try:
        tree = ET.parse(xml_file)
        root = tree.getroot()

        lines = []

        for element in root.iter():

            if element.text and element.text.strip():
                tag = element.tag.split("}")[-1]
                value = element.text.strip()

                line = f"{tag}: {value}"
                lines.append(line)
                print(line)

        output_file = output_dir / f"{xml_file.stem}_extracted.txt"

        output_file.write_text(
            "\n".join(lines),
            encoding="utf-8"
        )

        print("\nSaved:", output_file)

    except ET.ParseError as error:
        print("XML parsing error:", error)

print("\nXML EXTRACTION COMPLETE")