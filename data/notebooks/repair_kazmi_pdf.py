import fitz  # PyMuPDF

src = "data/raw/pakistan/kazmi_abbas_metallogeny.pdf"
dst = "data/raw/pakistan/kazmi_abbas_metallogeny_repaired.pdf"

old = fitz.open(src)
print("Pages found:", old.page_count)

new = fitz.open()
new.insert_pdf(old)          # copies pages into a fresh, flat page tree
new.save(dst, garbage=4, deflate=True)
print("Saved", dst, "with", new.page_count, "pages")