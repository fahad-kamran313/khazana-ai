from pypdf import PdfReader
from pathlib import Path

pdf_path = Path("data/raw/usgs/historical_reports/usgs_ofr_75_555_ziarat.pdf")
output_path = Path("data/processed/usgs_ofr_75_555_text.txt")

reader = PdfReader(str(pdf_path))

pages = []
for number, page in enumerate(reader.pages, start=1):
    text = page.extract_text() or ""
    pages.append(f"\n\n========== PAGE {number} ==========\n\n{text}")

full_text = "".join(pages)

output_path.parent.mkdir(parents=True, exist_ok=True)
output_path.write_text(full_text, encoding="utf-8")

print("PDF EXTRACTION COMPLETE")
print("Total pages:", len(reader.pages))
print("Extracted characters:", len(full_text))
print("Output:", output_path)
