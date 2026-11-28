# Right Furniture — ecommerce project

This repository is the working home for the new Right Furniture ecommerce experience. The supplied single-file storefront is the root entry page (`index.html`) and the existing admin UI is `dashboard.html`.

> **Backend status:** not started. The attached backend build checklist is preserved at [`docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md`](docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md) (the extra trailing blank line was normalized) for later, step-by-step implementation. This frontend currently uses browser-side demo/local storage behavior; it is not connected to real checkout, payments, inventory, customer accounts, or an API.

## Project files

- **[`index.html`](index.html)** — new storefront; single-file app with its embedded graphics and product data. This is the GitHub Pages entry point when Pages is enabled.
- **[`dashboard.html`](dashboard.html)** — supplied admin/dashboard UI. Backend integration is out of scope for now.
- **[`archive/`](archive/)** — complete, organized download of the existing public right-furniture.com website, kept together as a reference archive (HTML snapshots, styles/scripts, images/videos/fonts, product and collection data, design tokens, text extracts, original sitemaps, inventories, and downloader/verification scripts).
- **[`docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md`](docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md)** — owner's backend plan, read and preserved without beginning backend work.
- **[`_working_docs/`](_working_docs/)** — project rules, audit, changelog, implementation record, and roadmap.

## Working with the archive

The archive preserves the original package layout under `archive/`:

```text
archive/
├── 00_sitemaps_and_meta/
├── 01_html/
├── 02_css/
├── 03_js/
├── 04_images/
├── 05_fonts/
├── 06_products_data/
├── 07_design/
├── 08_text/
├── scripts/
├── _raw_sitemaps/
└── INVENTORY.md / inventory.json / inventory.csv / README.md
```

Run the project checks from the repository root (including JavaScript syntax, shared-search tests, and the archive inventory check):

```bash
python3 scripts/verify_project.py
```

To run the archive integrity check by itself:

```bash
python3 archive/scripts/verify_inventory.py
```

It should print `PASS`. To rebuild the archive's file inventory, run `python3 archive/scripts/build_inventory.py`.

## Preview and publishing

Open `index.html` locally, or serve this repository root with a static web server. The repository's intended GitHub Pages URL is:

```text
https://ahmed-sleem.github.io/right-furniture/
```

GitHub Pages must be enabled for that URL to go live; don't treat it as published until the deployment and live smoke test are verified. Keep the archive's original homepage at `archive/01_html/index.html`; it is separate from the new app entry page.

## Scope notes

- The `archive/` folder contains source-store material and scripts; the app is being built from the supplied new storefront and dashboard.
- No backend/API, database, payment integration, VPS setup, or backend scaffold is part of the current work.
- Original store content is © Right Furniture / Right Angle Company and its respective owners; archived for reference and project planning.
