import csv

priority = {r["site_id"]: r for r in csv.DictReader(
    open("data/processed/priority_sites_template.csv", encoding="utf-8-sig", newline=""))}

# file_name, title, site_id for the source row to copy name/url from, site_id to store
plan = [
    ("reko_diq_technical_report_2025.pdf", "Reko Diq NI 43-101 Technical Report (2025)", "PK001", "PK001"),
    ("usgs_ofr_75_496_nagell_1975.pdf", "Nagell (1975) - Sulphur deposits, Koh-i-Sultan volcanic complex", "PK004", "PK004"),
    ("kakar_etal_2013_muslim_bagh_ophiolite.pdf", "Kakar et al. (2013) - Petrology of mantle rocks from the Muslim Bagh Ophiolite", "PK005", "PK005"),
    ("chiniot_brochure.pdf", "Chiniot Iron Ore Project Brochure", "PK008", "PK008"),
    ("gems_gemmology_pakistan_2010.pdf", "Gems and Gemmology in Pakistan (2010)", "PK010", "PK010"),
    ("kazmi_abbas_metallogeny.pdf", "Metallogeny and Mineral Deposits of Pakistan (Kazmi and Abbas)", "PK003", ""),  # multi-site: blank
]

with open("data/documents/documents_draft.csv", "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f)
    w.writerow(["file_name", "title", "source_name", "source_url", "site_id"])
    for fn, title, src, sid in plan:
        p = priority[src]
        w.writerow([fn, title, p["source_name"], p["source_url"], sid])
print("Wrote data/documents/documents_draft.csv")