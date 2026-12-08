import csv
from pathlib import Path

from pdf_reader import read_chunks


def prepare_rows(pdf_folder, report):
    file_name = report["file_name"].strip()
    pdf_path = Path(pdf_folder) / file_name

    for chunk in read_chunks(pdf_path):
        yield {
            "file_name": file_name,
            "title": report["title"].strip(),
            "source_name": report["source_name"].strip(),
            "source_url": report["source_url"].strip(),
            "site_id": (report.get("site_id") or "").strip() or None,
            **chunk,
        }
def read_manifest(csv_path, pdf_folder):
    with open(csv_path, encoding="utf-8-sig", newline="") as csv_file:
        for report in csv.DictReader(csv_file):
            yield from prepare_rows(pdf_folder, report) 
def upload_report(client, pdf_folder, report):
    rows = list(prepare_rows(pdf_folder, report))
    if not rows:
        raise ValueError(f"No text extracted from {report['file_name']}")

    client.table("documents").upsert(
        rows,
        on_conflict="file_name,page,chunk_index",
    ).execute()

    return len(rows)  
if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Import geology reports")
    parser.add_argument("manifest", help="Path to documents.csv")
    parser.add_argument("pdf_folder", help="Folder containing the PDFs")
    parser.add_argument("--upload", action="store_true")
    args = parser.parse_args()

    if args.upload:
        from database import supabase

    with open(args.manifest, encoding="utf-8-sig", newline="") as csv_file:
        for report in csv.DictReader(csv_file):
            if args.upload:
                count = upload_report(supabase, args.pdf_folder, report)
                print(f"Uploaded {count} passages: {report['file_name']}")
            else:
                count = sum(1 for _ in prepare_rows(args.pdf_folder, report))
                print(f"Preview: {count} passages: {report['file_name']}")    