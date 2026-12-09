from pathlib import Path
import re

# Read the extracted USGS report
input_file = Path("data/processed/saindak_usgs_1972.txt")

text = input_file.read_text(encoding="utf-8")

# Geological terms to investigate
keywords = [
    "copper",
    "porphyry",
    "chalcopyrite",
    "mineralization",
    "alteration",
    "fault"
]

# Split the document into pages
pages = re.split(r"--- PAGE (\d+) ---", text)

results = []

for i in range(1, len(pages), 2):

    page_number = pages[i]
    page_text = pages[i + 1]

    for keyword in keywords:

        matches = list(
            re.finditer(
                re.escape(keyword),
                page_text,
                re.IGNORECASE
            )
        )

        for match in matches[:3]:

            start = max(0, match.start() - 250)
            end = min(len(page_text), match.end() + 350)

            passage = page_text[start:end]

            results.append(
                f"\nPAGE: {page_number}\n"
                f"KEYWORD: {keyword}\n"
                f"PASSAGE:\n{passage}\n"
                + "-" * 70
            )

# Save extracted evidence
output_file = Path(
    "data/processed/saindak_geological_evidence.txt"
)

output_file.write_text(
    "\n".join(results),
    encoding="utf-8"
)

print("GEOLOGICAL EVIDENCE EXTRACTION COMPLETE")
print("Pages examined:", (len(pages) - 1) // 2)
print("Passages extracted:", len(results))
print("Output:", output_file)