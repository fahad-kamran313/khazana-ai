from pathlib import Path
import re

# Load extracted USGS report
file_path = Path("data/processed/saindak_usgs_1972.txt")

text = file_path.read_text(encoding="utf-8")

# Geological keywords
keywords = [
    "copper",
    "gold",
    "porphyry",
    "mineralization",
    "ore body",
    "magnetite",
    "chalcopyrite",
    "geology",
    "alteration",
    "quartz",
    "intrusive",
    "fault"
]

print("=" * 60)
print("KHAZANA AI - SAINDAK GEOLOGICAL TEXT ANALYSIS")
print("=" * 60)

print("\nTotal characters:", len(text))

print("\nKEYWORD FREQUENCY")
print("-" * 40)

for keyword in keywords:
    count = len(
        re.findall(re.escape(keyword), text, re.IGNORECASE)
    )

    print(f"{keyword:<20}: {count}")

# Save keyword analysis
output = Path("data/processed/saindak_keyword_analysis.txt")

with output.open("w", encoding="utf-8") as file:
    for keyword in keywords:
        count = len(
            re.findall(re.escape(keyword), text, re.IGNORECASE)
        )
        file.write(f"{keyword}: {count}\n")

print("\nAnalysis saved to:", output)