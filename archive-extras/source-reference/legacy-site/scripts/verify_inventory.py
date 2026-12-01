#!/usr/bin/env python3
"""
Central verification for right-furniture-download.
Checks that every file listed in inventory.json exists and is non-empty,
and that expected counts match reality. Exits non-zero on any failure.
Per AGENT_RULES §0.2: this check MUST be able to fail — test by removing a file.
"""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
inv_path = ROOT/"inventory.json"
if not inv_path.exists():
    print("FAIL: inventory.json missing"); sys.exit(1)
inv = json.loads(inv_path.read_text(encoding="utf-8"))
errors = []
checked = 0
for section in ["pages","css","js","images","fonts"]:
    for item in inv.get(section, []):
        local = item.get("local","")
        p = ROOT/local
        checked += 1
        if not p.exists():
            errors.append(f"MISSING {section}: {local} (url={item.get('url','')[:100]})")
        elif p.stat().st_size == 0:
            errors.append(f"EMPTY {section}: {local}")
# Expected minimums (from live site 2026-11-28)
expected = {"pages": 58, "css": 46, "js": 29, "fonts": 6}
for k, v in expected.items():
    actual = len(inv.get(k, []))
    if actual < v:
        errors.append(f"COUNT {k}: inventory has {actual}, expected >= {v}")
# Product images must be 163
prod_imgs = [x for x in inv.get("images",[]) if "/products/" in x.get("local","")]
# Note: inventory images includes width-variant URLs (3255 entries) mapping to 327 files; check files instead
prod_files = list((ROOT/"04_images"/"products").rglob("*"))
prod_files = [p for p in prod_files if p.is_file()]
if len(prod_files) != 163:
    errors.append(f"PRODUCT IMAGES: found {len(prod_files)} files, expected 163")
# Products CSV rows
import csv
csv_path = ROOT/"06_products_data"/"products.csv"
if csv_path.exists():
    rows = list(csv.DictReader(csv_path.open(encoding="utf-8")))
    if len(rows) != 35:
        errors.append(f"PRODUCTS CSV: {len(rows)} rows, expected 35")
else:
    errors.append("MISSING products.csv")
print(f"Checked {checked} inventory entries, {len(prod_files)} product image files")
if errors:
    print(f"FAIL: {len(errors)} problem(s):")
    for e in errors[:50]:
        print(f" - {e}")
    sys.exit(1)
print("PASS: all inventory entries exist and are non-empty; counts match.")
