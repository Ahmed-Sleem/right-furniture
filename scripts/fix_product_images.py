#!/usr/bin/env python3
"""Ensure every product folder contains all its JSON images (copy shared files)."""
import json, shutil, urllib.parse
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
data = json.loads((ROOT/"06_products_data"/"products.json").read_text(encoding="utf-8"))
# index all downloaded images by filename
by_name = {}
for p in (ROOT/"04_images").rglob("*"):
    if p.is_file():
        by_name.setdefault(p.name, p)
fixed = 0
for prod in data["products"]:
    handle = prod["handle"]
    folder = ROOT/"04_images"/"products"/handle
    folder.mkdir(parents=True, exist_ok=True)
    for im in prod.get("images", []):
        src = im.get("src","")
        name = Path(urllib.parse.urlparse(src).path).name
        dest = folder/name
        if dest.exists():
            continue
        if name in by_name:
            shutil.copy2(by_name[name], dest)
            print(f"copied {name} -> products/{handle}/")
            fixed += 1
        else:
            print(f"MISSING {name} for {handle} src={src}")
print(f"Fixed {fixed} shared images")
