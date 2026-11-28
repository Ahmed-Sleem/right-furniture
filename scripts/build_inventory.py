#!/usr/bin/env python3
"""Regenerate inventory.json + INVENTORY.md + inventory.csv from disk reality."""
import csv, json
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent

def list_files(sub):
    base = ROOT/sub
    if not base.exists(): return []
    return sorted([str(p.relative_to(ROOT)) for p in base.rglob("*") if p.is_file()])

# Load download log for URL mapping where available
old = {}
try:
    inv = json.loads((ROOT/"inventory.json").read_text(encoding="utf-8"))
    for sec in ["pages","css","js","images","fonts"]:
        for item in inv.get(sec, []):
            old[item.get("local","")] = item.get("url","")
except Exception:
    pass

pages = list_files("01_html")
css = list_files("02_css")
js = list_files("03_js")
fonts = list_files("05_fonts")
images = list_files("04_images")
text = list_files("08_text")
products_data = list_files("06_products_data")
design = list_files("07_design")
meta = list_files("00_sitemaps_and_meta")

# Build new inventory (disk truth + URL where known)
new = {
    "generated_from_disk": True,
    "counts": {"pages_html": len(pages), "css": len(css), "js": len(js), "fonts": len(fonts), "images_media": len(images), "text_md": len(text), "products_data": len(products_data), "design": len(design), "meta": len(meta)},
    "pages": [{"local": p, "url": old.get(p,"")} for p in pages],
    "css": [{"local": p, "url": old.get(p,"")} for p in css],
    "js": [{"local": p, "url": old.get(p,"")} for p in js],
    "fonts": [{"local": p, "url": old.get(p,"")} for p in fonts],
    "images": [{"local": p, "url": old.get(p,"")} for p in images],
    "text": [{"local": p} for p in text],
}
# Keep download-log counts for reference
try:
    new["download_log_counts"] = {k: len(inv.get(k,[])) for k in ["pages","css","js","images","fonts"]}
    new["failed"] = inv.get("failed", [])
except Exception:
    pass
(ROOT/"inventory.json").write_text(json.dumps(new, indent=2, ensure_ascii=False), encoding="utf-8")

# CSV
with open(ROOT/"inventory.csv","w",newline="",encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["local_path","url","size_bytes"])
    for sec in ["pages","css","js","fonts","images","text"]:
        for item in new.get(sec, []):
            p = ROOT/item["local"]
            w.writerow([item["local"], item.get("url",""), p.stat().st_size if p.exists() else 0])

# MD
lines = []
lines.append("# Right Furniture — Inventory")
lines.append("")
lines.append("Generated from disk reality. `inventory.json` is the machine-readable source; `inventory.csv` is the spreadsheet version.")
lines.append("")
lines.append(f"- HTML pages: {len(pages)}")
lines.append(f"- CSS: {len(css)}")
lines.append(f"- JS: {len(js)}")
lines.append(f"- Fonts: {len(fonts)}")
lines.append(f"- Images/media (incl. 3 videos): {len(images)}")
lines.append(f"- Text extracts: {len(text)}")
lines.append(f"- Products data files: {len(products_data)}")
lines.append(f"- Design files: {len(design)}")
lines.append(f"- Meta/sitemap files: {len(meta)}")
lines.append("")
lines.append("## HTML pages")
lines.append("")
for p in pages:
    lines.append(f"- `{p}`")
lines.append("")
lines.append("## Products (35)")
lines.append("")
lines.append("See `06_products_data/CATALOG.md` and `06_products_data/products.csv`. Per-item: `06_products_data/products/{handle}.md` + `.json`. Images: `04_images/products/{handle}/` (163 files).")
lines.append("")
lines.append("## Collections (9)")
lines.append("")
lines.append("See `06_products_data/collections.csv`. Membership JSON: `06_products_data/collections_json/`.")
lines.append("")
(ROOT/"INVENTORY.md").write_text("\n".join(lines), encoding="utf-8")
print(f"Counts: pages={len(pages)} css={len(css)} js={len(js)} fonts={len(fonts)} images={len(images)} text={len(text)}")
