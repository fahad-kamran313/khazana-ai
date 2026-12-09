from pathlib import Path
import re

source = Path("data/processed/usgs_ofr_75_555_text.txt")
output = Path("data/processed/usgs_ofr_75_555_keyword_evidence.txt")

text = source.read_text(encoding="utf-8")

keywords = [
    "GIAIN",
    "BAUXITE",
    "LATERITE",
    "ZIARAT",
    "LORALAI",
    "ALUMINOUS",
    "LIMESTONE",
    "CHROMITE",
]

results = []

for keyword in keywords:
    matches = list(re.finditer(re.escape(keyword), text, re.IGNORECASE))
    results.append(f"\n{'=' * 55}\nKEYWORD: {keyword}\nMATCHES: {len(matches)}\n")

    for match in matches:
        start = max(0, match.start() - 250)
        end = min(len(text), match.end() + 350)
        passage = text[start:end].replace("\n", " ")
        results.append(f"\n{passage}\n")

output.parent.mkdir(parents=True, exist_ok=True)
output.write_text("\n".join(results), encoding="utf-8")

print("KEYWORD SEARCH COMPLETE")
for keyword in keywords:
    count = len(re.findall(re.escape(keyword), text, re.IGNORECASE))
    print(f"{keyword}: {count} matches")

print("Evidence file:", output)
