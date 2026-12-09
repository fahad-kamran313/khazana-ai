from pypdf import PdfReader
from pathlib import Path

# Locate the geological report
pdf_path = Path("data/documents/saindak_usgs_1972.pdf")

# Read the PDF
reader = PdfReader(pdf_path)

print("PDF successfully opened!")
print("Total pages:", len(reader.pages))

# Extract text from all pages
extracted_text = []

for page_number, page in enumerate(reader.pages, start=1):
    text = page.extract_text() or ""

    extracted_text.append(
        f"\n--- PAGE {page_number} ---\n{text}"
    )

# Save extracted text
output_path = Path("data/processed/saindak_usgs_1972.txt")

output_path.write_text(
    "\n".join(extracted_text),
    encoding="utf-8"
)

print("Text extraction completed!")
print("Saved to:", output_path)

# Display a short preview
print("\nFIRST 2000 CHARACTERS:\n")
print(output_path.read_text(encoding="utf-8")[:2000])