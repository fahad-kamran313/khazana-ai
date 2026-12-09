from bs4 import BeautifulSoup
from pathlib import Path

folder = Path("data/raw/usgs/anomaly_records")

for file in folder.glob("*.html"):

    print("\n" + "=" * 70)
    print("FILE:", file.name)
    print("=" * 70)

    html = file.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(html, "html.parser")

    # Remove scripts and styles
    for element in soup(["script", "style"]):
        element.decompose()

    text = soup.get_text(separator="\n", strip=True)

    output_file = file.with_suffix(".txt")
    output_file.write_text(text, encoding="utf-8")

    print(text[:7000])
    print("\nExtracted text saved:", output_file)

print("\nEXTRACTION COMPLETE")