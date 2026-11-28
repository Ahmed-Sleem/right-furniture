#!/usr/bin/env python3
"""Extract per-item details: CSV + per-product MD/JSON + collections mapping."""
import csv, html, json, re
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT/"06_products_data"
prod_data = json.loads((DATA/"products.json").read_text(encoding="utf-8"))
coll_data = json.loads((DATA/"collections.json").read_text(encoding="utf-8"))

# collection membership from collections_json
membership = {}  # handle -> [collection handles]
coll_titles = {c["handle"]: c["title"] for c in coll_data.get("collections", [])}
for f in sorted((DATA/"collections_json").glob("*.products.json")):
    ch = f.name.replace(".products.json","")
    try:
        d = json.loads(f.read_text(encoding="utf-8"))
        for p in d.get("products", []):
            membership.setdefault(p["handle"], []).append(ch)
    except Exception as e:
        print(f"warn {f}: {e}")

def strip_html(s):
    if not s: return ""
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</p>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()

def price_range(p):
    prices = [float(v["price"]) for v in p.get("variants", []) if v.get("price")]
    if not prices: return "", ""
    lo, hi = min(prices), max(prices)
    if lo == hi:
        return f"{lo:,.2f}", f"{lo:,.2f}"
    return f"{lo:,.2f}", f"{hi:,.2f}"

# CSV
csv_path = DATA/"products.csv"
with open(csv_path, "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["handle","title","product_id","vendor","product_type","status","price_min_EGP","price_max_EGP","variants_count","images_count","collections","url","created_at","updated_at"])
    for p in sorted(prod_data["products"], key=lambda x: x["title"]):
        lo, hi = price_range(p)
        w.writerow([p.get("handle",""), p.get("title",""), p.get("id",""), p.get("vendor",""), p.get("product_type",""), p.get("status",""), lo, hi, len(p.get("variants",[])), len(p.get("images",[])), "; ".join(membership.get(p["handle"],[])), f"https://right-furniture.com/products/{p.get('handle','')}", p.get("created_at",""), p.get("updated_at","")])
print(f"Wrote {csv_path}")

# Per-product MD + JSON
outdir = DATA/"products"
outdir.mkdir(exist_ok=True)
for p in prod_data["products"]:
    handle = p["handle"]
    (outdir/f"{handle}.json").write_text(json.dumps(p, indent=2, ensure_ascii=False), encoding="utf-8")
    lo, hi = price_range(p)
    desc = strip_html(p.get("body_html",""))
    lines = []
    lines.append(f"# {p.get('title','')} (`{handle}`)")
    lines.append("")
    lines.append(f"- **URL:** https://right-furniture.com/products/{handle}")
    lines.append(f"- **Product ID:** {p.get('id','')}")
    lines.append(f"- **Vendor:** {p.get('vendor','') or '[UNVERIFIED — empty in source]'}")
    lines.append(f"- **Type:** {p.get('product_type','') or '[UNVERIFIED — empty in source]'}")
    lines.append(f"- **Status:** {p.get('status','')}")
    lines.append(f"- **Price (EGP):** {lo} – {hi}" if lo!=hi else f"- **Price (EGP):** {lo}")
    lines.append(f"- **Collections:** {', '.join(membership.get(handle,[])) or '[UNVERIFIED — not in any collection JSON]'}")
    lines.append(f"- **Images:** {len(p.get('images',[]))} (local: `04_images/products/{handle}/`)")
    lines.append(f"- **Variants:** {len(p.get('variants',[]))}")
    lines.append("")
    lines.append("## Description (plain text from body_html)")
    lines.append("")
    lines.append(desc if desc else "[UNVERIFIED — no description in source]")
    lines.append("")
    lines.append("## Variants")
    lines.append("")
    lines.append("| # | Title | SKU | Price EGP | Available | Weight g |")
    lines.append("|---|-------|-----|-----------|-----------|----------|")
    for i, v in enumerate(p.get("variants", []), 1):
        lines.append(f"| {i} | {v.get('title','')} | {v.get('sku') or ''} | {v.get('price','')} | {v.get('available','')} | {v.get('grams','')} |")
    lines.append("")
    lines.append("## Images (remote URL → local file)")
    lines.append("")
    for im in p.get("images", []):
        src = im.get("src","")
        fname = Path(src.split("?")[0]).name if src else ""
        lines.append(f"- {src} → `04_images/products/{handle}/{fname}` (alt: {im.get('alt') or ''})")
    lines.append("")
    lines.append("## Raw HTML description")
    lines.append("")
    lines.append("```html")
    lines.append(p.get("body_html","") or "[empty]")
    lines.append("```")
    lines.append("")
    (outdir/f"{handle}.md").write_text("\n".join(lines), encoding="utf-8")
print(f"Wrote {len(prod_data['products'])} per-product MD+JSON in {outdir}")

# Collections summary
coll_path = DATA/"collections.csv"
with open(coll_path, "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["handle","title","products_count_json","products_count_collections_json","products","image_url","url"])
    for c in coll_data.get("collections", []):
        ch = c["handle"]
        members = []
        fpath = DATA/"collections_json"/f"{ch}.products.json"
        if fpath.exists():
            try:
                members = [p["handle"] for p in json.loads(fpath.read_text(encoding="utf-8")).get("products",[])]
            except Exception:
                pass
        img = (c.get("image") or {}).get("src","") if c.get("image") else ""
        w.writerow([ch, c.get("title",""), len(members), c.get("products_count",""), "; ".join(members), img, f"https://right-furniture.com/collections/{ch}"])
print(f"Wrote {coll_path}")

# Full catalog markdown
cat = []
cat.append("# Right Furniture — Full Product Catalog (35 items)")
cat.append("")
cat.append("Source: `products.json` (Shopify) downloaded 2026-11-28. Prices in EGP (LE). See `products.csv` for machine-readable table.")
cat.append("")
cat.append("| # | Product | Handle | Price EGP | Variants | Images | Collections |")
cat.append("|---|---------|--------|-----------|----------|--------|-------------|")
for i, p in enumerate(sorted(prod_data["products"], key=lambda x: x["title"]), 1):
    lo, hi = price_range(p)
    price = lo if lo==hi else f"{lo}–{hi}"
    cat.append(f"| {i} | {p.get('title','')} | `{p.get('handle','')}` | {price} | {len(p.get('variants',[]))} | {len(p.get('images',[]))} | {', '.join(membership.get(p['handle'],[]))} |")
cat.append("")
(DATA/"CATALOG.md").write_text("\n".join(cat), encoding="utf-8")
print(f"Wrote {DATA/'CATALOG.md'}")
print(f"Membership map: {len(membership)} handles mapped")
