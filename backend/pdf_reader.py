from pypdf import PdfReader


def read_pages(pdf_path):
    reader = PdfReader(pdf_path)
    for page_number, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            yield page_number, text
def read_chunks(pdf_path):
    words_per_chunk = 150

    for page_number, text in read_pages(pdf_path):
        words = text.split()
        for start in range(0, len(words), words_per_chunk):
            yield {
                "page": page_number,
                "chunk_index": start // words_per_chunk,
                "text": " ".join(words[start:start + words_per_chunk]),
            }