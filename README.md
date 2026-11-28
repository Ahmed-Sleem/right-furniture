# Right Furniture — Repository

**Repo:** https://github.com/Ahmed-Sleem/right-furniture (public, `main`)
**Store:** https://right-furniture.com/ (Shopify Dawn, Egypt / EGP)

This repo is the permanent home for everything Right Furniture — so nothing depends on a local workspace. It contains:

- **Complete store download** (folders `00_`–`08_text/`, `INVENTORY.md`, `inventory.json/csv`): 58 pages, 35 products with full details, 337 images/media, 46 CSS, 29 JS, 6 fonts, design system. Start with `INVENTORY.md` and `06_products_data/CATALOG.md`.
- **`storefront.html`** — single-file React storefront (original: `RIGHT_FURNITURE (2).html`, 7.8 MB). Inter font, EGP prices, cart in `localStorage` (`rf-cart`), embedded images. Open directly in a browser.
- **`dashboard.html`** — single-file admin dashboard SPA (original: `RIGHT_FURNITURE_dashboard.html`, 50 KB). Hash routing (`#/orders`, `#/products`, `#/customers`), login, `localStorage` (`rf-admin`). Open directly in a browser.
- **`scripts/`** — downloader, extractors, and `verify_inventory.py` (run it: must print PASS).
- **`_working_docs/`** — agent rules, audit/gaps, implementation log, changelog, roadmap.

> Note: repo name uses a hyphen (`right-furniture`) because GitHub forbids spaces in repo names.

---

# Right Furniture — Complete Download & Organization

**Source:** https://right-furniture.com/ (Shopify Dawn theme, Egypt / EGP)
**Downloaded:** 2026-11-28
**Total:** 650+ files, ~395 MB — everything discoverable on the public storefront.

This package contains the complete public content of the store: every page, every product with full details, every image/video/font, the full CSS/JS design system, and readable text extracts — organized so each item is findable in seconds.

---

## Quick start

| I want… | Go to |
|---------|-------|
| Browse the catalog (all 35 products, prices) | `06_products_data/CATALOG.md` |
| Spreadsheet of all products | `06_products_data/products.csv` |
| Details of one item (specs, variants, images) | `06_products_data/products/{handle}.md` (e.g. `right.md`) |
| Full raw data for one item | `06_products_data/products/{handle}.json` |
| Photos of one item | `04_images/products/{handle}/` |
| Web design (colors, fonts, layout) | `07_design/DESIGN.md` + `07_design/design-tokens.json` |
| Any page as it looked live (HTML) | `01_html/` (mirrors URL structure) |
| Readable text of any page | `08_text/` (same structure, `.md`) |
| Master file list | `INVENTORY.md` / `inventory.csv` / `inventory.json` |
| Verify nothing is missing | `python3 scripts/verify_inventory.py` |

---

## Folder map

```
right-furniture-download/
├── README.md                  ← you are here
├── INVENTORY.md               ← master inventory (human-readable)
├── inventory.json / .csv      ← master inventory (machine-readable)
├── 00_sitemaps_and_meta/      ← sitemaps, robots.txt, agents.md, products.json, collections.json
├── 01_html/                   ← 58 pages mirrored (index, products/, collections/, pages/, policies/, blogs/, search, cart…)
├── 02_css/                    ← 46 theme CSS files (base.css + components)
├── 03_js/                     ← 29 theme JS files
├── 04_images/
│   ├── products/{handle}/     ← 163 product photos (35 folders, one per item)
│   ├── collections/           ← 7 collection cover images
│   ├── site/                  ← logo, favicon, homepage banners, dimension drawings, etc.
│   └── videos/                ← 3 product videos (.mp4)
├── 05_fonts/                  ← 6 Trirong font files (400/700, normal/italic, woff2+woff)
├── 06_products_data/
│   ├── CATALOG.md             ← all 35 products in one table
│   ├── products.csv           ← all 35 products (spreadsheet)
│   ├── products.json          ← full Shopify catalog (raw)
│   ├── collections.csv / .json
│   ├── collections_json/      ← per-collection product lists
│   └── products/{handle}.md/.json  ← per-item details (35 × 2)
├── 07_design/
│   ├── DESIGN.md              ← design documentation (brand, type, color, layout, nav)
│   ├── design-tokens.json     ← single source of truth (machine-readable)
│   └── design-tokens.css      ← single source of truth (CSS variables)
├── 08_text/                   ← 55 readable text extracts (one per page)
└── scripts/
    ├── download_all.py        ← downloader (re-runnable, resumable)
    ├── extract_products.py    ← catalog builder
    ├── extract_design.py      ← design extractor
    ├── extract_text.py        ← text extractor
    ├── fix_product_images.py  ← shared-image fixer
    ├── build_inventory.py     ← inventory builder
    └── verify_inventory.py    ← verification (must PASS; fails if any file missing)
```

---

## What's inside (counts verified 2026-11-28)

- **58 HTML pages:** homepage, 35 products, 9 collections + `all`, 2 pages (contact, about-us), blog index, 3 policies, search, cart, `agents.md`, `.well-known/ucp`, `products.json`, `collections.json`.
- **35 products** (163 photos, 100+ variants): beds (6), bedsides (4), chairs (5), sofas (8), dining sets (4), wardrobes (4), dressers (2), next-day delivery (2). Prices LE 5,200 – 51,400 EGP. Full table in `06_products_data/CATALOG.md`.
- **46 CSS + 29 JS:** complete Dawn theme (t/3) + Judge.me reviews app.
- **337 images/media:** 163 product + 7 collection + 164 site + 3 videos.
- **6 fonts:** Trirong (the only typeface — body + headings).
- **Design system:** 5 color schemes, 104 tokens. Light-only (no dark mode). See `07_design/DESIGN.md`.

## Known limitations (honest gaps)

- **Shopify dynamic features** (live cart/checkout, predictive search, account login) are saved as static HTML snapshots — they need the live store to function. This is inherent to any static download.
- **Blog is empty:** `/blogs/news` exists but has no articles (verified — sitemap + page both empty).
- **Shipping policy 404:** `/policies/shipping-policy` does not exist on the live site (verified). Only privacy, terms, and refund policies are live.
- **Collection count mismatch:** `collections.json` says RIGHT SOFAS has 13 products, but the actual product list has 8 (8 + 27 others = 35 total, matching `products.json`). The 13 appears stale in Shopify. Both numbers are preserved as-is in the data files.
- **Image width variants:** the site serves the same photo at many widths (`&width=…`). One full file per photo is stored (deduplicated by filename); the HTML still references the width URLs.

## Re-running / verifying

```bash
python3 scripts/verify_inventory.py   # must print PASS
python3 scripts/build_inventory.py    # regenerate inventory from disk
```

To re-download: `python3 scripts/download_all.py` (skips files already present).

## Source & attribution

All content © Right Furniture / Right Angle Company, via their public Shopify storefront. Downloaded for organization/backup. Product descriptions, photos, and design © their respective owners.
