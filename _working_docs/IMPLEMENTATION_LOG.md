# Implementation Log — Task 1: Download & Organize right-furniture.com

## 2026-11-28 — Task 1 complete

- **What:** Downloaded everything discoverable on https://right-furniture.com/ and organized into right-furniture-download/ (656 files, ~394 MB).
- **Files touched:** right-furniture-download/ (01_html 58, 02_css 46, 03_js 29, 04_images 337 incl. 3 videos, 05_fonts 6, 06_products_data 35×MD+JSON+CSV+CATALOG, 07_design DESIGN.md+tokens, 08_text 55, scripts 7, README/INVENTORY/inventory.json/csv).
- **Tests:** scripts/verify_inventory.py — PASS (476 entries checked, 163 product images, 35 CSV rows). Break-check: removed 02_css/base.css → verify FAILED with exit 1 (correct), restored → PASS.
- **Verification commands & output:**
  - `python3 scripts/download_all.py` → pages=58 css=46 js=29 images=3255 entries fonts=6 failed=0
  - `python3 scripts/fix_product_images.py` → Fixed 9 shared images; product images 163/163
  - `python3 scripts/extract_products.py` → 35 MD+JSON, CATALOG.md, products.csv
  - `python3 scripts/extract_design.py` → DESIGN.md, design-tokens.json/css (5 schemes, 104 tokens)
  - `python3 scripts/extract_text.py` → 55 text files
  - `python3 scripts/build_inventory.py` → pages=58 css=46 js=29 fonts=6 images=337 text=55
  - `python3 scripts/verify_inventory.py` → PASS; break-check FAIL-then-PASS confirmed
  - Secret scan: no real secrets (one false positive: Shopify portable-wallets JS contains the word "apiKey" as code, no key value). No .env/credentials found.
- **Self-check:**
  - Is the gap fully fixed? Yes — every sitemap URL + extra pages downloaded (0 failures), every product has MD+JSON+images, design fully tokenized.
  - Is everything wired and production-ready? The download package is complete and verified. The live store's dynamic checkout/search cannot be made static — logged as GAP-001, not hidden.
  - Does the test really validate the behavior? Yes — verify_inventory.py was observed failing when a file was removed (exit 1) and passing when restored (exit 0). It checks existence + non-empty + counts, not just "script ran".

## 2026-11-28 — Task 2: Verify all items present (found & fixed snapshot loss)

- **What:** Re-verified all shop items against the live store; found 193 files lost between sessions (snapshot cap), restored all from live URLs, refreshed products.json timestamps, re-verified 35/35.
- **Files touched:** right-furniture-download/ (restored 192 files incl. favicon; refreshed products.json + regenerated 35 per-item MD/JSON + CSV/CATALOG; rebuilt inventory.json/csv/INVENTORY.md).
- **Tests:** verify_inventory.py FAIL (193 missing) → restore → PASS. Per-item check: 35/35 HTML+MD+JSON+images+prices OK vs live. Live comparison: handles 35==35, sitemap identical, content diffs 0 (only updated_at bumped), collections 8/8 identical. Break-check: remove base.css → exit 1 FAIL; restore → exit 0 PASS.
- **Verification commands & output:**
  - `python3 scripts/verify_inventory.py` (before) → FAIL: 193 problems
  - Live fetch + diff → HANDLES IDENTICAL, SITEMAP IDENTICAL, CONTENT DIFFS 0
  - `python3 scripts/restore_missing.py` → Restored 191, failed 1 (favicon, no URL in inventory) → favicon fetched manually
  - `python3 scripts/extract_text.py` → 55 files (restored .well-known/ucp.md)
  - `python3 scripts/build_inventory.py` → pages=58 css=46 js=29 fonts=6 images=337 text=55
  - `python3 scripts/verify_inventory.py` (after) → PASS, exit 0
- **Self-check:**
  - Is the gap fully fixed? Yes — 35/35 items present with HTML+details+images, all verified vs live today. Residual persistence risk (GAP-005) is logged, not hidden.
  - Is everything wired and production-ready? The package is complete and verified NOW. Images exceed the workspace snapshot cap, so full persistence across sessions is not guaranteed — user advised to download now.
  - Does the test really validate the behavior? Yes — observed FAIL (exit 1) when a file was removed and PASS (exit 0) when restored; per-item check compared prices/images against live JSON, not just file existence.

## 2026-11-28 — Task 3: Create repo right-furniture & push everything

- **What:** Created public repo Ahmed-Sleem/right-furniture (name uses hyphen — GitHub forbids spaces), pushed 667 files (239 MB): full download package + storefront.html + dashboard.html + working docs.
- **Files touched:** right-furniture/ (git repo, main, identity Ahmed-Sleem <Ahmed-Sleem@users.noreply.github.com>); remote https://github.com/Ahmed-Sleem/right-furniture.git.
- **Tests:** verify_inventory.py PASS inside repo (476 entries, 163 images). Secret scan clean (AKIA substring in base64 glTF proven false positive; 0 standalone keys; 0 PATs). git diff --check: only trailing whitespace in verbatim Shopify HTML (expected, not modified).
- **Verification commands & observed output:**
  - API GET repo → 404 (did not exist); POST /user/repos → 201 Created
  - `git commit` → e35954a (667 files, 164478 insertions)
  - Push via http.extraHeader AUTH → `[new branch] main -> main`; TOKEN/AUTH unset
  - `git rev-parse HEAD` == `git rev-parse origin/main` → e35954af463d2089582762c36ad8601da6c27f67
  - `git status` → clean; `git remote -v` → credential-free; `.git/config` scan → clean (no extraheader/PAT)
  - API tree → 18 top-level entries matching local; API commit → e35954a, correct author
- **Self-check:**
  - Is the gap fully fixed? Yes — GAP-005 resolved: everything now lives on GitHub, not just the workspace.
  - Is everything wired and production-ready? Repo is public, main branch, verified remote. GitHub Pages NOT enabled (not requested) — storefront/dashboard are viewable via repo file preview / raw, not as a live site. Stated explicitly, not hidden.
  - Does the test really validate the behavior? Yes — verify PASS + hash equality + API tree check prove the remote actually holds the files; secret scans prove no PAT leaked.

## 2026-11-28 — Task 4: archive organization + storefront entry + search parity

- **What:** Moved the original complete website download into `archive/`; set supplied new storefront as root `index.html`; retained root `dashboard.html`; saved the supplied backend checklist under `docs/backend/` (content retained; trailing blank line normalized); unified integrated/floating search state and result generation; matched footer background to newsletter panel through the shared `--ink` design token; prepared a Pages workflow that publishes only the app pages.
- **Backend scope:** Checklist fully read and preserved. No backend/API/database/auth/payment/VPS code or scaffold started.
- **Tests:** `python3 scripts/verify_project.py` PASS (4 inline JS blocks parse; archive verifier checks 476 entries/163 product images; 3 Node search tests pass). Archive break-check FAIL exit 1 on missing CSS → restore PASS. Search test broken-matcher check FAIL exit 1 → restored PASS. Footer mismatch check FAIL exit 1 → restored PASS. Local HTTP smoke: `/`, `/index.html`, `/dashboard.html`, and `/archive/06_products_data/CATALOG.md` all HTTP 200.
- **Pages:** `.github/workflows/pages.yml` configured to package only `index.html` and `dashboard.html`; remote Pages source still must be enabled and deployment smoke-tested.
- **Commit/push status:** Validated local commit `57e49ee` on `main`; working tree clean. Not pushed in this session. Prior PAT was exposed in chat and is not reused. Waiting for a fresh authorized credential; do not store it in files or Git config.
- **Open item:** GAP-006 — push validated changes, enable Pages, observe workflow deployment, and verify live URL after receiving fresh authorization.

## 2026-11-28 — Task 5: selected catalog, category menus, shared search and handoff

- **What:** Kept only FLICK, TRI, RIGHT SOFA, RIGHT BED, COUCHY, DROBE 3 and ETY in the new storefront. Added inline-SVG dropdown links for the eight requested categories to both nav bars; category selection filters the selected catalog, with explicit empty states for categories not represented in the seven-item preview. Made search state/results a single shared controller/panel, including when opening search from the floating scrolled nav. README is exactly the intended GitHub Pages URL.
- **Source mapping:** DROBE 3 product title uses downloaded handle/folder `drobe-4`; `drobe-3-copy` is DROBE 4. The source archive remains intact.
- **Asset handoff:** `../right-furniture-gui-assets-handoff.zip` (51,930,213 bytes) and uncompressed `../right-furniture-gui-assets-handoff/`. Includes 38 selected-product images in seven product folders, each source JSON/MD, original logo/favicon, 162 other site images, 7 collection covers, 6 font files, design docs/tokens and 46 theme CSS files; inventory includes source paths, media types and SHA-256. ZIP testzip, exact file-list comparison and every listed SHA-256 passed.
- **Files touched in repository:** `index.html`, `README.md`, `scripts/verify_project.py`, `tests/search.test.js`, `tests/navigation.test.js`, this log, `CHANGELOG.md`, and `AUDIT_AND_TODO.md`.
- **Tests:** `python3 scripts/verify_project.py` PASS (476 inventory entries, 163 source product images, seven Node regression tests, four inline-script syntax checks); local `/`, `/index.html`, `/dashboard.html` HTTP 200; `git diff --check` PASS. Deliberately mutating active search state makes search tests fail; restoring makes them pass. Deliberately mutating a category handle makes navigation tests fail; restoring makes them pass. Full project text-source and `.git/config` secret scans report no credential patterns.
- **External status:** Commit `46e8d24` was pushed to `main`; `git fetch` verified SHA `46e8d245fb5317316109755e883d7596e0394b20` matches remote, with credential-free Git config and clean worktree at verification. The first Pages run failed because the Pages site was not enabled; enabled it for workflow builds and dispatched run `46196648818`. The Pages URL now returns HTTP 200; served storefront is byte-for-byte identical to local `index.html` (8,161,597 bytes; SHA-256 `0244b75278c34a373d0ece085a4a88d2448a7fb476abaaff6dafb51369d18b29`). Deploy job was still in progress at this update. Local preview server remains on port 4173. No backend implementation started.
- **Self-check:** GUI/menu/search and asset package are locally implemented and checks pass. The published-site requirement is **not complete** because the remote has not received this change and the Pages endpoint is 404. Need fresh user authorization before using the approved push flow; after push, verify hashes/workflow/live interactions.

## 2026-11-28 — Task 6: hero slider exit-before-hide animation

- **Request:** Make the furniture hero slider feel more elegant and ensure the replaced item travels completely out of view before disappearing; preserve the existing slider and 3D behavior.
- **Implementation:** 3D slide motion now derives its horizontal travel from camera frustum, view offset, and model size, then removes the outgoing scene only after the transition completes. Poster fallback exits by over two viewport widths, delays fade until its slide has cleared, and is not replaced until its exit/fade completes. Rapid requests queue in order. Reduced-motion users skip the poster exit animation.
- **Files:** `index.html`, `tests/hero-slider.test.js`, `scripts/verify_project.py`, this log, `CHANGELOG.md`, and `AUDIT_AND_TODO.md`.
- **Verification:** `python3 scripts/verify_project.py` PASS (476 archive inventory entries, 4 inline JavaScript blocks parse, 11 Node tests pass); each of four new slider checks failed under a corresponding deliberate production mutation and passed after restoration; local preview port 4173 response hash matches local `index.html` (`c2d7c0fc35c03a77451d7776ea0c73a8eda2d9a97cc3d537c3a6894c9e124225`); `git diff --check` PASS.
- **Deployment:** Feature commit `a57aef25309ef36894a6d184a34640c6dac5df35` and documentation follow-up `40ee4b5f56a0e90d14cad939c7e3f07c4514e534` are pushed to `main`; post-push fetch confirms local/remote equality and a clean worktree. Pages workflow run `46201396775` completed successfully (build + deploy). Live Pages returns HTTP 200 and its 8,163,143-byte `index.html` is byte-identical to local (SHA-256 `c2d7c0fc35c03a77451d7776ea0c73a8eda2d9a97cc3d537c3a6894c9e124225`). Git config contains no credential. The user-supplied PAT was used transiently and not stored.

## 2026-11-28 — Task 7: Product assets, favicon, and bilingual search data (validated; push pending)

- **Request:** Organize the uploaded product images under one repository assets root, apply systematic names, install a padded circular sofa favicon, add English/Arabic product tags, confirm requested SVG category menus, publish through the Pages workflow, and leave further logo instructions to the user.
- **Archive/mapping:** Renamed `new images .zip.txt` to `.zip`, confirmed ZIP integrity, and extracted safely. Visual inspection of the contact sheet resolved the two `EXTRA` assets to ETY dining-set dimensions and FLICK chair dimensions. The duplicate RIGHT BED source JPEG is byte-identical to its pair, so it is represented by a single final image and both original filenames are noted in the manifest.
- **Assets:** 28 unique JPEGs organized under `assets/product-images/<product-id>/`, with SHA-256, dimensions, bytes, source names, product and description in `manifest.csv`. Seven product entries have English and Arabic tags/synonyms in `assets/product-tags.json`. The sofa favicon is circularly clipped and enlarged; SVG, 512×512 PNG, and 180×180 Apple touch icon are referenced in storefront and dashboard. Original source logo, favicon SVG, and Instapay SVG are preserved unchanged under `assets/brand/` for later direction.
- **Navigation/deployment:** Verified all eight requested categories and SVG logos already exist in both navigation surfaces; left the shared menu implementation unchanged. Extended Pages workflow to copy all of `assets/` into the deployment artifact.
- **Files changed:** `.github/workflows/pages.yml`, `index.html`, `dashboard.html`, `scripts/verify_project.py`, new `assets/`, checklist, and project logs/audit.
- **Validation:** `python3 scripts/verify_project.py` PASS (476 archive entries, four inline JS blocks, all 11 Node tests); Pillow decoded all 28 JPEGs; tag/image coverage and unique SHA-256 values checked; favicon SVG geometry and PNG dimensions checked; Pages artifact smoke check and `git diff --check` PASS. Five mutation checks each failed as expected: missing image, bilingual language marker, favicon link, favicon scale, missing workflow asset copy; all original files restored and final verifier passed. Secret-pattern scan is clean; Git remote/config contains no credentials.
- **Push/deployment:** Validated changes are committed locally on `main`; remote push and deployment are pending fresh, safe GitHub authorization. Earlier PAT is exposed and will not be reused. GitHub connector lookup returned unsupported in this Arena environment. Do not claim Pages or the live site contains these new assets until post-push verification completes.
- **Scope boundary:** No new search behavior, no later brand/logo redesign, and no backend implementation.

## 2026-11-28 — Task 8: Separate Shop link and Categories dropdown

- **Request:** Remove NEXT-DAY DELIVERY from the category dropdown; keep Shop but move dropdown access to a separate Categories item.
- **Implementation:** In both the hero and floating navs, Shop now directly links to `#shop`, and Categories is the separate dropdown button. The menu has the remaining seven categories and their existing SVG icons. Renamed `RF_MENU_COLLECTIONS`, the renderer, and menu-close function to category-oriented identifiers; collection filtering logic remains unchanged.
- **Files:** `index.html`, `tests/navigation.test.js`, `tests/search.test.js`, `scripts/verify_project.py`, this log, `CHANGELOG.md`, and `_working_docs/thinking/04_points_categories_separate_from_shop.md`.
- **Validation:** Central verifier PASS (476 archive entries, 11 Node tests, four inline JavaScript parses); `git diff --check` PASS. Targeted mutations removing the Categories label and reintroducing NEXT-DAY DELIVERY each made navigation tests fail, then originals were restored.
- **Push:** Local changes are verified and ready to commit. Remote push is still blocked: earlier PAT is exposed, must not be reused or pasted, and the GitHub connector is unsupported in this session. No live-site update is claimed.

## 2026-11-29 — Task 9: Checkout preview, three-column product detail, and 3D/AR model reuse

- **What:** Restored `NEXT-DAY DELIVERY` in the separate `Categories` dropdown (no guessed icon); redesigned the product overlay into three columns (featured still image, interactive 3D viewer + variant/qty/Add-to-cart/Buy-now/AR controls, scrollable gallery with zoom lens + specifications); extracted shared catalog/gallery/detail/model manifests under `assets/`; imported 22 `.glb`/`.usdz` files from `Ahmed-Sleem/3d-furniture` (`aba7341e19aed82eb4950b729de4cd858f210a43`); added WebXR hit-test AR, Quick Look, and Scene Viewer paths; added frontend-only `checkout.html` (COD, InstaPay, Visa/Mastercard preview choices without card fields or fake order placement); removed unconfirmed numeric warranty/lifespan/delivery copy.
- **Files touched:** `index.html`, `checkout.html`, `assets/product-catalog.js`, `assets/product-details.js`, `assets/product-images/gallery.json`, `assets/product-images/gallery.js`, `assets/models/*`, `tests/checkout.test.js`, `tests/product-details.test.js`, `tests/navigation.test.js`, `scripts/verify_project.py`.
- **Tests & verification:** `python3 scripts/verify_project.py` PASS (476 archive entries, 17 Node tests, inline JS syntax checks).

## 2026-11-29 — GAP-010 & GAP-012: Pages workflow permission constraint + central verifier checks for `checkout.html`, external JS, and 3D models

- **Gap IDs & description:**
  - `GAP-010` (OPEN — external GitHub App permission boundary): `.github/workflows/pages.yml` on `main` (`cebe0cc`) copies `index.html dashboard.html` to `_site/` without `checkout.html` or `assets/`. Pushing an update to `.github/workflows/pages.yml` from Arena's GitHub App was rejected by GitHub (`refusing to allow a GitHub App to create or update workflow .github/workflows/pages.yml without workflows permission`). Kept `.github/workflows/pages.yml` unchanged at `cebe0cc` so the 78-file codebase and asset update pushes and merges to `main`; updating `pages.yml` in GitHub's web editor (`cp index.html checkout.html dashboard.html _site/` + `cp -R assets _site/assets`) will publish `checkout.html` and `assets/` to live GitHub Pages.
  - `GAP-012` (CLOSED): `scripts/verify_project.py` did not check `checkout.html`, external JS syntax, JSON/JS manifest parity, or `.glb`/`.usdz` SHA-256/magic headers.
- **Files touched:** `scripts/verify_project.py` (`.github/workflows/pages.yml` kept at `cebe0cc`).
- **Tests added/updated:** Central verifier checks `checkout.html` existence + 3 favicon links, parses 6 inline + 4 external JS scripts with `node --check`, validates `gallery.json == gallery.js` and `models/catalog.json == models/catalog.js`, and verifies all 22 `.glb`/`.usdz` byte counts, SHA-256 digests, and `glTF`/`PK` headers.
- **Verification commands & observed output:**
  - Break-checks (`workflow-copy`, `checkout-favicon`, `checkout-inline-js`, `model-sha256`, `gallery-single-source`) each exited `1` with the expected diagnostic; restored run exited `0` (`PASS: 6 inline and 4 external JavaScript blocks parse successfully`, 18/18 Node tests PASS).
- **Self-check:**
  - Is `GAP-012` fully fixed? Yes — all local pages, scripts, galleries, and 22 3D/AR models are verified by `scripts/verify_project.py`.
  - Is `GAP-010` honestly tracked? Yes — documented as open in `AUDIT_AND_TODO.md` until `.github/workflows/pages.yml` is updated with `workflows` permission so live Pages copies `checkout.html` and `assets/`.
  - Does the test really validate the behavior? Yes — all guards were observed failing under deliberate mutation before restoration.

## 2026-11-29 — GAP-011: Prevent double width-scaling of pre-scaled variant `.glb` models in Three.js and WebXR AR

- **Gap ID & description:** `GAP-011` — Upstream `Ahmed-Sleem/3d-furniture` exported dedicated pre-scaled `.glb` files (`right-bed-full.glb` `1.510×0.860×2.160m`, `right-bed-queen.glb` `1.710×0.860×2.160m`, `couchy-200.glb` `2.000×0.700×0.950m`, `drobe-3-180.glb` `1.800×2.000×0.600m`), whereas `openP`, `selV`, and `requestAR` in `index.html` loaded those variant `.glb` files and simultaneously multiplied X scale by legacy `v.sx` (`0.8`, `0.9`, `1.11`, `1.12`), distorting widths in both the 3D detail viewer and WebXR room placement.
- **Files touched:** `index.html`, `tests/product-details.test.js`.
- **Tests added/updated:** Added VM execution test in `tests/product-details.test.js` asserting `sx === 1` in `pv.show(...)` and `arRoot.scale === [1, 1, 1]` in `requestAR(...)` for all dedicated variant `.glb` files, plus fallback `v.sx` preservation when a variant shares a base `.glb`.
- **Verification commands & observed output:**
  - `node --test tests/product-details.test.js` PASS (4/4).
  - Two break-checks (`double-scale-regression` and `fallback-scale-regression`) each exited `1` with `AssertionError` before restoration.
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 18/18 Node tests, 6 inline + 4 external JS blocks).
- **Self-check:**
  - Is the gap fully fixed? Yes — `openP`, `selV`, and `requestAR` all use `variantScaleX(p, vi, files)`.
  - Is everything wired and production-ready? Yes — Quick Look `.usdz` (`allowsContentScaling=0`), Scene Viewer `.glb` (`resizable=false`), WebXR AR, and Three.js detail viewer all agree on 1:1 metric proportions. Note: physical iPhone Quick Look and Android ARCore/WebXR camera placement cannot be hardware-tested inside the headless sandbox and remain noted as device-level runtime checks.
  - Does the test really validate the behavior? Yes — executes the real functions inside `node:vm` and fails under both regression directions.

## 2026-11-29 — Task 11: Checkout notice removal, full-bleed card cropping, and product detail redesign

- **What:**
  - Removed the prototype payment notice (`Prototype only: payment options are display choices, not active payment services. No payment is taken.`) and unused `.notice` CSS from `checkout.html`.
  - Updated `assets/product-images/gallery.json` and `gallery.js` identically with per-product distinct `closeup` photographs (`closeupPos`, `closeupScale`) and mathematically centered thumbnail crop framing (`thumbPos`, `thumbOrigin`, `thumbScale`), and updated `.pa`, `.rs .rt`, `.rm .a`, `.it .rt`, and `checkout.html` `.line-item img` to edge-to-edge `object-fit: cover` thumbnails with zero padding.
  - Redesigned `#ov` / `.rf-product-layout` in `index.html` and enriched `assets/product-details.js`: locked `#ov`, `#oc`, and `.rf-product-layout` to `100dvh` with `overflow: hidden` and `scrollbar-width: none` so only `.rf-details-column` scrolls on desktop; rendered full-bleed `100dvh` borderless/paddingless closeup photography in `.rf-product-still`; removed background, border, radius, kicker bar, and `#dvi` ghost backdrop from `.rf-3d-stage` while enlarging 3D camera framing (`pv.cfg`) and adding mouse-wheel zoom on `#dvc`; reordered `.rf-details-column` strictly as Header -> bigger full-bleed image-only slideshow (zero borders, zero padding, zero text labels) -> Description -> Interactive visual bar stats (`cm`/`m` unit toggle, variant-reactive spatial dimension bars against a 300 cm room reference, interactive craft/profile bars, truthful delivery/warranty ledger, and care/craft accordions).
- **Files touched:** `checkout.html`, `index.html`, `assets/product-details.js`, `assets/product-images/gallery.json`, `assets/product-images/gallery.js`, `tests/checkout.test.js`, `tests/product-details.test.js`, `scripts/verify_project.py`, and `_working_docs/*.md`.
- **Tests & verification:**
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 163 archive product images, 21/21 Node tests, 6 inline + 4 external JS syntax checks).
  - Six targeted break-checks (`checkout-notice`, `card-crop`, `viewport-lock`, `gallery-labels`, `details-order`, `closeup-distinct`) each failed (`exit=1`) under deliberate mutation and passed (`exit=0`) after restoration.
  - Live HTTP preview server on `0.0.0.0:4173` returned `200 OK` across HTML, JS manifests, and all 28 product JPEGs.
- **Self-check:**
  - Are all requested changes wired and production-ready? Yes — every card surface, checkout line item, and all 7 product detail pages + multi-size variants share synchronized single-source data in `gallery.{json,js}` and `product-details.js` without introducing unconfirmed warranty/lifespan/delivery claims.
  - Do the automated tests validate real behavior? Yes — `tests/product-details.test.js` executes `renderProductDetails`, `updateProductStats`, and variant/unit transitions inside `node:vm` across all 7 products and was verified via mutation break-checks.

## 2026-11-29 — Task 12: Pre-edit snapshot archive, 2-column product page (Photo/3D toggle, VSM shadow & 3D splash), Right Bed hero, and cohesive checkout

- **What:**
  - Created `versions_archive/2026-11-29_05-36-54_Cairo/` prior to any code edits, archiving untouched copies of `index.html`, `checkout.html`, `dashboard.html`, `assets/product-catalog.js`, `assets/product-details.js`, `assets/product-images/gallery.{json,js}`, and `assets/models/catalog.{json,js}` from commit `218cad852e7c32174b755697d79e9bfc7f304c64` alongside `SNAPSHOT_MANIFEST.json` (verified by SHA-256 in `scripts/verify_project.py`).
  - Promoted `assets/product-images/right-bed/right-bed-mattress-front.jpeg` to `hero` and `images[0]` for `right-bed` in `assets/product-images/gallery.{json,js}` with calibrated thumbnail crop framing (`thumbPos: "50% 80%"`, `thumbOrigin: "50% 96%"`, `thumbScale: 1.28`), and removed every `"demo"`, `"preview"`, and `"prototype"` string across `index.html` and `checkout.html`.
  - Upgraded `getModel` (`MP`/`ML` live progress forwarding) and `class V` (`autoFloor = 1` + `new V(c, 1, 1)`) in `index.html` so the product 3D viewer casts physical `THREE.VSMShadowMap` soft directional shadows onto a `THREE.ShadowMaterial` floor anchored directly under each piece's feet (`this.floor = -m.userData.hh * bVal; this.look = 0`), and added the branded `#rf3dSplash` loading overlay until the first 3D frame renders.
  - Replaced the 3-column product overlay (removing `.rf-product-still`) with an adaptive 2-column editorial layout: Left column (`#rfLeftCol`) contains gallery thumbnails at top + finish swatch (`d.swatch`), variant sizes, quantity stepper/subtotal, AR controls, and interactive `cm`/`m` spatial scale & craft bars below; Right column (`#rfRightCol`) contains `#rfMainStage` on top with the high-mounted `#rfStageToggle` (`Photo` ↔ `3D Object`, pausing `pv.on = 0` in Photo mode) and the elevated white `#rfDetailsCard` below (title, dynamic price, `Add to cart`, `Buy now`, synced wishlist bookmark, overview, care accordions, and specifications), reordering naturally on `< 768px` via CSS `display: contents`.
  - Rebuilt `checkout.html` in RIGHT FURNITURE's shared `Inter` + `--bg`/`--g1`/`--ink`/`--acc`/`--foil` design system with frosted `.gl` sticky header, dark `--ink` footer, inline cart quantity controls, and reusable SVG `<symbol>` badges for **Visa** and **Mastercard** (adapted from MIT `activemerchant/payment_icons`), **InstaPay** (extracted from `assets/brand/instapay-logo-original.svg`), and **Cash on delivery**, while maintaining truthful pre-backend non-submission behavior.
- **Files touched:** `versions_archive/2026-11-29_05-36-54_Cairo/*`, `index.html`, `checkout.html`, `assets/product-details.js`, `assets/product-images/gallery.json`, `assets/product-images/gallery.js`, `tests/checkout.test.js`, `tests/navigation.test.js`, `tests/product-details.test.js`, `scripts/verify_project.py`, and `_working_docs/*.md`.
- **Tests & verification:**
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 163 archive product images, pre-edit snapshot SHA-256 check, 21/21 Node tests, 6 inline + 4 external JS syntax checks).
  - Eight mutation break-checks (`snapshot-integrity`, `checkout-demo-word`, `index-preview-word`, `checkout-missing-icon`, `product-3d-no-vsm-shadow`, `product-3d-splash-skipped`, `stage-toggle-no-pause`, `right-bed-old-hero`) each exited `1` and restored to `0`.
  - Live HTTP server on `0.0.0.0:4173` returned `200 OK` across `/`, `/checkout.html`, `right-bed-mattress-front.jpeg`, JS manifests, and `.glb` models.
- **Self-check:**
  - Are all requested GUI items wired and cohesive? Yes — storefront, 2-column product page, 3D stage toggle/splash/shadow, Right Bed photography, and checkout share one visual language with zero demo/preview labels and truthful pre-backend behavior.
  - Do automated tests execute real runtime logic? Yes — Node VM tests exercise `setStageMode`, `loadProduct3D`, `setStageSplash`, `renderProductDetails`, `selV`, `requestAR`, and `checkout.html`'s `renderSummary` + submit handler.

## 2026-11-29 — Task 13: Ultra-minimal unified product page refinement

- **What:**
  - Removed `<header class="rf-pdp-top">`, header/column color splits, `.rf-left-col` vertical border, `"Gallery"` heading, `"1 / 4"` (`#rfThumbCount`) counter, and `.rf-prof-note` / `.rf-scale-note` callout boxes in `index.html`, unifying the entire `#ov` product page on `var(--bg)` (`#faf8f4`) with lightweight `RIGHT FURNITURE / Category` navigation at top-left and a floating `.cb.rf-corner-cart` button beside `.cl` at top-right.
  - Locked `#rfLeftCol` to `overflow: hidden` (zero scrollbar, zero vertical scroll) with fluid `dvh`-scaled spacing (plus `<560px` landscape compact safety and `<760px` stacked mobile ordering via `display: contents`); styled `#rfGalleryThumbs` as a 2-row horizontal-in-place grid (`grid-template-rows: repeat(2, ...); grid-auto-flow: column; overflow-x: auto; scrollbar-width: none`) with dynamic `--cols` (`2` for `<=4`, `3` for `5–6`, `2.75` for `7+` images) and vertical-wheel-to-horizontal scrolling; placed ONLY buying controls (`Finish`, `Size`, `Quantity` + `#rfActionTotal`, `Add to cart`, `Buy now`, and `#rfSaveBtn`) underneath the thumbnails.
  - Fixed right-column photo cropping by replacing implicit grid track sizing with flex containment (`#rfGalleryFrame { display: flex; align-items: center; justify-content: center; overflow: hidden }` and `#rfGalleryImage { min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; border-radius: 14px }`), preserving 1:1 hover zoom lens alignment (`ib = img.getBoundingClientRect()`).
  - Kept `.rf-main-stage` still (`flex: 0 0 clamp(265px, 54dvh, 530px)`) while `#rfDetailsCard` (`flex: 1 1 auto; min-height: 0; overflow-y: auto`) scrolls underneath, forwarding desktop `wheel` events over the photo stage directly to `#rfDetailsCard.scrollTop`; wove all per-product craft notes (`profile.map(r => r.note).join(" ")`) into normal `.rf-detail-craft` prose inside `#rfDetailsCard` alongside Specifications, `cm`/`m` Dimensions bars, and Care accordions.
  - Placed circular `38×38` `AR` (`#rfQuickLook` / `#rfArButton` with `.rf-ar-badge`) and `Reset` (`#rfModelReset`) orbs beside `#rfStageToggle` inside `.rf-stage-cluster`, spring-animating into view (`cubic-bezier(.34,1.56,.64,1)`) when switching to `3D` and collapsing cleanly in `Photo` mode.
- **Files touched:** `index.html`, `tests/product-details.test.js`, `scripts/verify_project.py`, and `_working_docs/*.md`.
- **Tests & verification:**
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 163 archive product images, pre-edit snapshot SHA-256 check, 21/21 Node tests, 6 inline + 4 external JS syntax checks).
  - Seven mutation break-checks (`reintroduce Gallery text`, `reintroduce rf-prof-note callout`, `make left column scrollable`, `break 2-row horizontal thumbnails`, `crop right-column photo with cover`, `remove circular AR reveal in 3D`, `reintroduce top menu split`) each exited `1` and restored to `0`.
  - Live HTTP preview server on `0.0.0.0:4173` returned `200 OK` for `/index.html` and `/checkout.html`.
- **Self-check:**
  - Are all 7 user feedback points implemented without regressing VSM 3D shadows, 3D loading splash, Right Bed hero, or checkout? Yes — verified both statically and via `node:vm` runtime execution across all 7 catalog items and a 9-image horizontal-scroll gallery simulation.

## 2026-11-29 — Task 14: Pre-edit archive, black-on-white circular Inter `R` favicon, resizable 2-column split product page & backend-ready buy dock

- **What:**
  - Created `versions_archive/2026-11-29_15-17-11_Cairo/` BEFORE any edits, archiving untouched copies of `index.html`, `checkout.html`, `dashboard.html`, `assets/brand/favicon.svg`, `assets/brand/favicon.png`, `assets/brand/apple-touch-icon.png`, `assets/product-catalog.js`, `assets/product-details.js`, `assets/product-images/gallery.{json,js}`, and `assets/models/catalog.{json,js}` from commit `50875b41a570c852a4fb9bf8a5a4d73c21540e07` alongside `SNAPSHOT_MANIFEST.json` (verified byte-for-byte + SHA-256 in `scripts/verify_project.py`).
  - Extracted the exact uppercase `'R'` glyph `<path>` from `@fontsource/inter` (`Inter 800 ExtraBold`) via `opentype.js` in `/tmp`, built `assets/brand/favicon.svg` (`1024×1024` `#ffffff` circle + optically centered `#000000` `'R'` path with `fill-rule="evenodd"`), and rendered anti-aliased RGBA `assets/brand/favicon.png` (`512×512`) and `assets/brand/apple-touch-icon.png` (`180×180`) via `@resvg/resvg-js` while keeping `assets/brand/favicon-original.svg` untouched.
  - Reorganized `#ov` (`<style id="rf-product-checkout">`, `openP`, `renderProductDetails`, `renderProductGallery`, `clampSplitPct`, `applyProductSplit`, `bindProductSplit`) into an interactive 2-column desktop split (`>= 860px`) with a hoverable + draggable `#rfSplitHandle` (`role="separator"`, `aria-orientation="vertical"`, `[38%, 72%]` + `340px` min-pane clamp, pointer capture, directional `ew-resize`/`e-resize`/`w-resize` cursor adapted from `bvaughn/react-resizable-panels`, double-click & `Enter` reset to `58%`, `ArrowLeft`/`ArrowRight`/`Home`/`End`, and `rAF` `pv.fit()` + `pv.r.render()` in `3D` mode) and a `< 860px` mobile single-scroll flow with a sticky bottom `#rfBuyDock`:
    - **Left Column (`#rfLeftCol`)**: `RIGHT FURNITURE / Category` breadcrumb, large uncropped `#rfMainStage` at top (`flex: 1 1 auto; min-height: 0`), and horizontal `#rfGalleryThumbs` selector strip directly underneath (`flex: none`).
    - **Right Column (`#rfRightCol`)**: scrollable `#rfDetailsCard` on top (`flex: 1 1 auto; overflow-y: auto` with big `800`-weight `<h2>` product name, live price, Overview + woven `.rf-detail-craft` prose, `Specifications` including `<dd id="rfSpecFinish">${p.f}</dd>`, `cm`/`m` Dimensions scale, and Care accordions) above a fixed non-scrolling `#rfBuyDock` card at the bottom (`Size` options, `1..20` Quantity + `#rfActionTotal`, `Add to cart`, `Buy now`, Save — with zero standalone `Finish` / `Walnut / natural linen` swatch block).
  - Hardened `rf-cart` in both `index.html` and `checkout.html` (`resolveCartLine`, `add`, `chg`, `rc`, `qty`, `updateQty`, `renderSummary`) for Backend Phase 6/7 (`P6.1`, `P6.2`, `P6.10`, `P7.1`): stores `{i, vi, q, productId, variantId, variantLabel}`, resolves by `productId`/`variantId` first with `{i, vi}` fallback, clamps `q` to `1..20` (max `30` lines), and binds `data-product-id` / `data-variant-id` + `v.inStock !== false` button availability on `#rfBuyDock`.
- **Files touched:** `versions_archive/2026-11-29_15-17-11_Cairo/*`, `assets/brand/{favicon.svg,favicon.png,apple-touch-icon.png,README.md}`, `index.html`, `checkout.html`, `tests/product-details.test.js`, `tests/checkout.test.js`, `scripts/verify_project.py`, and `_working_docs/*.md`.
- **Tests & verification:**
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 163 archive product images, both pre-edit snapshots SHA-256 verified, 23/23 Node tests, 6 inline + 4 external JS syntax checks).
  - Six mutation break-checks (`favicon white circle removed`, `standalone Finish chip re-added to buy dock`, `desktop split handle removed`, `bottom buy dock made scrollable instead of fixed`, `checkout 1..20 line cap broken`, `pre-edit archive SHA/byte manifest tampered`) each exited `1` and restored to `0`.
  - Live HTTP preview server on `0.0.0.0:4173` returned `200 OK` across `/`, `/checkout.html`, `/dashboard.html`, and all three brand icon assets.
- **Self-check:**
  - Does the product page maximize the main visual on the left with thumbnails underneath, let web users hover & drag the split divider, keep a big title + scrollable details on top-right with a fixed Finish-free buying card at bottom-right, and adapt cleanly on mobile while staying 100% backend-ready? Yes — verified statically and via `node:vm` runtime execution.

## 2026-11-29 — Task 15: Intro & shop card cleanup, systematic room covers, and product page split reset / maximized adaptive stage / full-width right-column bars

- **What:**
  - Created `versions_archive/2026-11-29_15-56-47_Cairo/` BEFORE editing website/asset files, archiving byte-verified copies of `index.html`, `checkout.html`, `dashboard.html`, brand icons, and catalog/detail/gallery/model manifests from commit `c91cdb2867b812c9c3bd4f19c8c88a219d74c76b` alongside `SNAPSHOT_MANIFEST.json` (verified in `scripts/verify_project.py`).
  - Copied attached `/tmp/arena-coding-uploads/rooms.zip.txt` to `/tmp/rf-rooms-unpack/rooms.zip`, verified ZIP integrity (`unzip -t`), visually inspected all 3 renders, installed them under `assets/room-covers/` as `living-sunlit-lounge-suite.jpeg` (`928×1152`), `bedroom-sunlit-suite-bed-wardrobe.jpeg` (`1376×768`), and `dining-sunlit-beechwood-table-set.jpeg` (`1376×768`) with `assets/room-covers/manifest.csv` (zero OS metadata), removed `/tmp/rf-rooms-unpack`, and wired `ROOM_COVERS` into `#rm` (`Living` -> `Seating`, `Bedroom` -> `Bedroom`, `Dining` -> `Dining`).
  - Removed `"Drag to rotate"` (`#hint`, `.hint` CSS, and `$("#hint")` inside `hv.onI`) from `<header class="hero">` and removed the `3D` badge (`.d3` CSS and `<span class="d3">3D</span>` inside `card=`) from shop item cards.
  - Updated `#ov` in `index.html`:
    1. **Reset split handle on every open**: Set `RF_DEFAULT_SPLIT = 60`, removed `sessionStorage` `rf-pdp-split` read/write, and set `rfSplitPct = RF_DEFAULT_SPLIT` inside `openP()` so every PDP open starts at `60%` (`[36%, 76%]` clamp, `340px` min pane, double-click/`Enter` reset).
    2. **Maximized adaptive Photo & 3D stage**: Positioned `.rf-crumb` and `.rf-stage-bar` cleanly over `#rfMainStage` with compact left-column framing, set `.rf-gallery-frame img { width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain }` so photos expand smoothly beyond intrinsic dimensions across the full `[36%, 76%]` split range without cropping, stored `m.userData.sz = s` in `getModel`, called `this.fit()` in `V.show`, and replaced the static `5.85` camera distance clamp in `pv.cfg` with perspective frustum fitting (`sw*.5/(t*a*.84)`, `sh*.5/(t*.8)`) so 3D furniture fills ~84% stage width / ~80% stage height and scales live during slider drag.
    3. **Full-width right column & restored gold bar studios**: Shared `--rf-rpad: clamp(20px, 2.4vw, 34px)` and `syncRightDockWidth()` (`--rf-sbw: (card.offsetWidth - card.clientWidth) + "px"`) across `#rfDetailsCard` and `#rfBuyDock` (`0px` horizontal width delta), and rendered 100%-width Header (`<h2>`, `#rfDetailPrice`, `#rfHeadDim`, `d.extraMetric`), Overview (`max-width: none`), `Dimensions & scale` (`#rfDimBars` with `cm`/`m` toggle), all 4 per-product `Craft & material profile` gold bars (`#rfProfList` + `.rf-detail-craft` notes), `Specifications` (`Key detail`, `Finish`, truthful `Delivery`/`Warranty`), and Care accordions.
- **Files touched:** `versions_archive/2026-11-29_15-56-47_Cairo/*`, `assets/room-covers/{living-sunlit-lounge-suite.jpeg,bedroom-sunlit-suite-bed-wardrobe.jpeg,dining-sunlit-beechwood-table-set.jpeg,manifest.csv}`, `index.html`, `scripts/verify_project.py`, `tests/product-details.test.js`, and `_working_docs/*.md`.
- **Tests & verification:**
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 3 pre-edit snapshots SHA-256 verified, `room-covers/manifest.csv` SHA-256 verified, 24/24 Node tests, 6 inline + 4 external JS syntax checks).
  - Five mutation break-checks (`#hint Drag to rotate`, `.d3 shop card badge`, `openP split reset`, `photo stage width:auto`, `#rfProfList Craft bars`) each exited `1` and restored to `0`.
  - Live HTTP preview server on `0.0.0.0:4173` verified `200 OK` across `/`, `/checkout.html`, `/dashboard.html`, brand favicons, and all 3 room cover JPEGs.
- **Self-check:**
  - Are all 6 Session 15 requirements complete, visually clean, and protected by runtime tests? Yes — verified both statically and via `node:vm` execution across all 7 catalog items and live HTTP asset checks.

## 2026-11-29 — Task 16: Checkout security-note removal, clean repo brand logo integration & sizing, and integrated single-page checkout

- **What:**
  - Created `versions_archive/2026-11-29_16-29-22_Cairo/` BEFORE editing website/asset files, archiving byte-verified copies of 14 HTML/brand/catalog/gallery/model files from commit `93f584e95fda86e2db4db8ef1d4edfdf8e48132f` alongside `SNAPSHOT_MANIFEST.json` (enforced in `scripts/verify_project.py`).
  - Inspected every subpath of `assets/brand/logo-original.svg` (preserving it untouched at SHA-256 `9e1d56224ea63ec7df2080ad2a2f6b850844bd656c0a73db699d103838b806c5`), removed the 37 `#ffffff` raster-trace background fringe subpaths and 1px edge slivers, tightened `viewBox` from `"0 0 1562 339"` to `"20 14 1524 307"`, and generated `assets/brand/logo.svg` (`#14120f` wordmark/arrows, `#6d685f` sofa, `#8a8275` `BY RIGHT ANGLE`) for light surfaces and `assets/brand/logo-dark.svg` (`#f3ead7` wordmark/arrows, `#c6a55c` champagne-gold sofa, `#a99f8b` `BY RIGHT ANGLE`) for dark `#14120f` surfaces.
  - Wired `.rf-brand-img` with responsive optical sizing across `index.html` (`#nav .lg` `33px`/`27px`, hero `.ht .hl` `clamp(32px,3vw,42px)`, PDP `.rf-crumb-brand` `22px`, checkout `.co-brand` `clamp(30px,2.7vw,36px)`, `#splash .sb1` `clamp(210px,32vw,360px)`, `footer#why .fbig` `clamp(220px,34vw,440px)`, `#pt` `clamp(180px,22vw,260px)`, and `.co-foot__brand` `28px`), `dashboard.html` (`.lv-brand` `clamp(32px,3vw,40px)` + `.br` `30px`/`26px` + live `./` store link), and `checkout.html`, while preserving `.bn` (`<span>RIGHT</span><span>FURNITURE</span>`) behind the 3D hero stage.
  - Removed `.co-sec-note` (`"For security, card payments redirect to our PCI-compliant payment provider once order processing is active."`) completely.
  - Evaluated multi-page (`checkout.html`) vs single-page (`#coView` inside `index.html`) checkout across UX, performance, state consistency, and Backend Phase 6/7 readiness: integrated `<section id="coView" hidden aria-label="Checkout">` directly inside `index.html` (`body.cop` native document scroll, shared `cart`/`resolveCartLine`/`chg`/`save`/`rc` pipeline, `hv.on=0` pause while open, `#checkout` hash + `history.pushState`/`popstate`/`hashchange` + instant `hideSplash(1)` on cold `#checkout` load, and `checkoutIdempotencyKey` rotating per `(cart + paymentMethod)` for `P7.2`), while keeping `checkout.html` as a minimal query-preserving redirect bridge (`location.replace("./"+(location.search||"")+"#checkout")`).
- **Files touched:** `versions_archive/2026-11-29_16-29-22_Cairo/*`, `assets/brand/{logo.svg,logo-dark.svg,README.md}`, `index.html`, `checkout.html`, `dashboard.html`, `tests/checkout.test.js`, `scripts/verify_project.py`, and `_working_docs/*.md`.
- **Tests & verification:**
  - `python3 scripts/verify_project.py` PASS (476 archive entries, 4 pre-edit snapshots SHA-256 verified, brand SVG viewBox/fringe/hash checks, 25/25 Node tests, 6 inline + 4 external JS syntax checks).
  - Three mutation break-checks (`re-add .co-sec-note PCI note`, `revert buyNow to location.href="checkout.html"`, `inject #ffffff fringe path into logo.svg`) each exited `1` and restored to `0`.
  - Visually verified 1:1 rasterized composite sheet across all light/dark header, breadcrumb, sidebar, and footer bars via `@resvg/resvg-js` + `read_file`, and verified `HTTP 200 OK` across all HTML & SVG routes on `0.0.0.0:8000`.
- **Self-check:**
  - Is the PCI security note completely gone, are the repo brand logos crisp and balanced on both light and dark surfaces, and does integrated single-page checkout share live cart state while keeping `/checkout.html` URLs working? Yes — verified statically, visually, and via `node:vm` execution.

## 2026-11-29 — supplied product-cutout intro replacement (published)

- **Request:** Replace the active Scattered Prints intro with the supplied `index (2)-2.html` product-cutout showcase, retaining normal storefront behavior and the image-gated splash lifecycle.
- **Pre-edit preservation:** Created `versions_archive/2026-11-29_20-44-43_Cairo/` before implementation. Its 22-file `SNAPSHOT_MANIFEST.json` records file sizes and SHA-256 digests for the baseline storefront, existing intro assets/focused intro test, catalog sources, and verifier.
- **Implementation:** Replaced only the scoped `#intro` with the supplied showcase’s oversized animated product wordmark, local cutout imagery, cursor-lit floor shadows, parallax, timed progression, product thumbnails, previous/next controls, swipe, arrow-key navigation, responsive portrait control layout, reduced-motion behavior, normal scrolling, and accessible live/manual controls. “Shop this piece” preserves its `#shop` fallback and opens the matching shared storefront product when the overlay is available. Existing nav, search, cart, checkout, PDP, lazy Three.js, 3D, and AR code were retained.
- **Assets:** Extracted the five supplied embedded transparent WebPs unchanged to `assets/intro/product-cutouts/` and recorded their ordered IDs, dimensions, byte lengths, source geometry, and SHA-256 hashes in `assets/intro/product-cutout-showcase-manifest.json`. Added local preload links; removed the superseded active `room-{1,2,3}.webp` and `scattered-prints-manifest.json` copies, all preserved in the pre-edit archive.
- **Integrity and regression coverage:** Reworked `tests/hero-slider.test.js` and `scripts/verify_project.py` to enforce the five local supplied cutouts, manifest hashes/dimensions, image-gated `whenHeroReady()` lifecycle, catalog mapping, desktop/mobile layouts, manual controls/swipe/keys/product opening, reduced motion, no base64/canvas/WebGL/scattered implementation, and the new snapshot integrity.
- **Validation:** `node --test tests/hero-slider.test.js` → 7/7 PASS. `python3 scripts/verify_project.py` → PASS (476 inventory entries, 32 Node subtests, 3 inline + 7 external scripts parse). A production JSDOM mount verified image gating, five-item catalog mapping, controls, and 1440×900 wiring. HTTP smoke on `0.0.0.0:4173` returned `200` for the page, manifest, and all five cutouts. Deliberately moving `assets/intro/product-cutouts/tri.webp` made the verifier fail with the expected required-file error (exit 1); restoring it returned the full verifier to PASS.
- **Publish:** PR [#19](https://github.com/Ahmed-Sleem/right-furniture/pull/19) merged as `40c1b106ae0a693f8a408a33ed9124ea5f428030`; Pages workflow [46742231628](https://github.com/Ahmed-Sleem/right-furniture/actions/runs/46742231628) completed successfully for that exact main SHA. GitHub Pages API reports workflow publishing at `https://ahmed-sleem.github.io/right-furniture/`.
- **Known limitation:** A full visual browser screenshot/physical-device pass was not available in this environment (no installed Chromium/Playwright, and direct Pages HTTP is outside the outbound-host allowlist). The static preview, DOM runtime test, responsive VM coverage, deployment workflow, and all project checks passed; a real-browser visual confirmation remains a prudent future smoke check.
