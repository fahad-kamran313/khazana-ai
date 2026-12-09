import pymupdf

doc = pymupdf.open("data/raw/pakistan/kazmi_abbas_metallogeny_repaired.pdf")
empty = [i + 1 for i, p in enumerate(doc) if len(p.get_text().strip()) < 50]
print("Pages:", doc.page_count, "| near-empty pages:", len(empty))
print("First empty pages:", empty[:20])

terms = ["Duddar", "Khewra", "Nokkundi", "Chiniot", "Saindak", "Muslim Bagh", "Thar"]
for t in terms:
    hits = [i + 1 for i, p in enumerate(doc) if t.lower() in p.get_text().lower()]
    print(f"{t}: {len(hits)} pages, e.g. {hits[:8]}")
