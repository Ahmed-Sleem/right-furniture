# Audit and Todo — Right Furniture Download (Task 1)

## Open gaps (tracked, not hidden)

- [ ] GAP-001 (Limitation, not a bug): Shopify dynamic features (live cart/checkout, predictive search, account) are static HTML snapshots only. They require the live store to function. No action possible in a static download. Status: OPEN — documented in right-furniture-download/README.md.
- [ ] GAP-002 (Site content): Blog /blogs/news is empty (no articles). Verified via sitemap + page fetch. Status: OPEN — nothing to download; recorded so it is not mistaken for a missed download.
- [ ] GAP-003 (Site content): /policies/shipping-policy returns 404 on the live site. Only privacy/terms/refund exist. Status: OPEN — recorded; do not invent a shipping policy.
- [ ] GAP-004 (Site data): collections.json reports RIGHT SOFAS = 13 products, but the actual product list contains 8 (35 total matches products.json). The 13 appears stale in Shopify. Status: OPEN — both numbers preserved as-is; do not "fix" source data.

## Closed gaps

- [x] GAP-000: Shared product images initially assigned to only one product folder (right-1 missing, right had 9/14). Fixed by scripts/fix_product_images.py — now 163/163. Evidence: verify_inventory.py PASS + per-folder counts.

## Session 2 (2026-11-28) — verification & restore

- [x] GAP-005 (Persistence risk — RESTORED, risk remains): Between sessions the package shrank 656→463 files (394MB→123MB); 193 files missing (191 images + ucp.html + 1 text file). Root cause: workspace snapshot cap ~128MB vs 231–394MB package (best-effort persistence). All 193 restored from live URLs this session; verify PASS. Residual risk: images (216MB) still exceed the cap and may truncate again next snapshot. Essential data (16MB: HTML/CSS/JS/products/design/text) is safe. Mitigation: user should download the package now; restore script (scripts/restore_missing.py) can re-fetch anything lost. Status: RESTORED — risk OPEN.

## Session 3 (2026-11-28) — GitHub repo created & pushed

- [x] GAP-005 (Persistence risk): RESOLVED by pushing everything to GitHub (Ahmed-Sleem/right-furniture, commit e35954a). Workspace snapshot cap no longer matters — repo is the permanent home. Evidence: local HEAD == origin/main (e35954a), remote tree 18 entries, working tree clean, credential-free remote.

## Session 4 (2026-11-28) — storefront entry + archive layout (publication pending)

- [x] Original downloaded Right Furniture package moved under `archive/` without changing its internal paths; archive has 657 files / ~231 MB. `python3 archive/scripts/verify_inventory.py` PASS; break-check (temporarily move `archive/02_css/base.css`) FAIL exit 1 as expected, restore → PASS.
- [x] Root `index.html` is the supplied new storefront; `dashboard.html` retained. The backend checklist is preserved at `docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md` (all text retained; its extra trailing blank line was normalized for clean diffs); it was read but no backend/API/database/payment/VPS implementation was started.
- [x] Integrated and floating search now use one shared query state, matcher, renderer, and result markup. `tests/search.test.js` tests both entry points and no-results behavior; deliberate broken-matcher test failed as expected, restored test PASS.
- [x] Mailing-list panel and footer now both use `var(--ink)` (#14120f). Central verifier deliberately failed when footer was changed to a mismatching color, then passed after restore.
- [x] GitHub Pages workflow prepared to publish only `index.html` and `dashboard.html`, excluding the source archive from the deployment artifact. Local HTTP smoke test: `/`, `/index.html`, `/dashboard.html`, and archived catalog returned HTTP 200.
- [ ] GAP-006 (External publish): Pages settings and GitHub push still pending. Previous PAT was exposed in chat and is intentionally not reused; need a fresh authorized credential before modifying the remote. Local preview is running; validated changes are committed locally as `57e49ee`, but no claim that the remote repo or Pages site is updated yet.

## Session 5 (2026-11-28) — selected-store GUI and assets complete locally

- [x] GAP-007 (Local storefront scope): New root storefront has exactly the seven requested products and eight requested inline-SVG category links in both navigation surfaces; source catalog mapping and category filtering are tested. No unrelated source products were removed from the full archive.
- [x] GAP-008 (Floating-menu search parity): Both search entry points now share one active-search/query state and one results element/controller. Search switching, result persistence, no-results state, z-order/ARIA, close behavior and both DOM nav instances have automated tests; intentional controller and handle mutations were observed failing before restoring.
- [x] Asset handoff: one ZIP plus uncompressed gallery folder include all available images for each selected product, matching product data, logo/favicon and requested site/design materials. CRC, entry-set and SHA-256 checks pass.
- [x] README content: exactly one intended Pages URL, with no description text.
- [ ] GAP-006 is nearly complete: `46e8d24` is pushed to `main`; the Pages URL returns HTTP 200 and the served storefront is byte-identical to local `index.html` (8,161,597 bytes, SHA-256 `0244b75278c34a373d0ece085a4a88d2448a7fb476abaaff6dafb51369d18b29`). Pages was enabled for workflow builds after the first run failed at configuration; rerun `46196648818` had build success and deploy still in progress at this update. Confirm workflow conclusion and clean remote state before closing.
- [x] Backend remains untouched.

## Session 6 (2026-11-28) — hero slider animation refinement

- [x] GAP-009 (Outgoing visuals disappear before clearing view): fixed in local source. The 3D model exit distance accounts for the viewport frustum and item size; fallback poster travels beyond the viewport and fades only after its exit. Four focused regression tests cover exit geometry, deferred scene removal, poster exit/replacement and serialized requests; each was observed failing under an intentional mutation and passed after restoration.
- [x] Existing project checks and local preview: `python3 scripts/verify_project.py` PASS (11 Node tests, 4 inline scripts parse, archive inventory PASS); local port 4173 response hash matches the changed `index.html`.
- [x] Push: commit `a57aef25309ef36894a6d184a34640c6dac5df35` is on `main`; post-push fetch confirms local/remote hash equality, clean worktree, credential-free Git config.
- [x] GAP-006 / Pages deployment: workflow run `46201396775` completed successfully (build and deploy); live URL returns HTTP 200 and the 8,163,143-byte `index.html` exactly matches local SHA-256 `c2d7c0fc35c03a77451d7776ea0c73a8eda2d9a97cc3d537c3a6894c9e124225`.

## Session 7 (2026-11-28) — new product images, circular favicon, bilingual tags

- [x] Uploaded archive validated/extracted; visual contact sheet used to map ambiguous `EXTRA` files to ETY and FLICK. Byte-identical RIGHT BED source pair deduplicated and documented.
- [x] 28 product images organized and renamed under `assets/product-images/`; manifest includes original source mapping, final names, dimensions, bytes and SHA-256. All decoded successfully.
- [x] Enlarged sofa favicon circle, SVG/PNG/touch icon installed in storefront and dashboard. Source logo/favicon/Instapay SVGs retained for later user direction.
- [x] Product tags file includes seven catalog items and English/Arabic synonyms. No new search behavior introduced.
- [x] Existing eight requested inline-SVG menu categories verified in both nav surfaces; shared implementation unchanged. Pages workflow now publishes the assets folder.
- [x] Central verification and 11 regression tests pass. Five new-guard break checks (image, bilingual tags, favicon reference, favicon scale, workflow copy) fail as expected under mutation; restored verifier passes. `git diff --check` passes.
- [ ] Push the validated local `main` commit and verify Pages/live assets. The PAT pasted in chat is exposed; do not reuse it. GitHub connector lookup reports unsupported; wait for a fresh safe authorization channel. Until then, do not claim the remote or live site is updated.
- [x] Preserve the remaining original logo/SVG material without guessing about later user instructions.

## Session 8 (2026-11-28) — Shop link separated from Categories dropdown

- [x] Remove NEXT-DAY DELIVERY from the menu data.
- [x] Keep Shop as a separate direct link and add a Categories dropdown trigger in both nav surfaces; seven SVG category entries remain.
- [x] Navigation tests, central verifier, and `git diff --check` pass. Both targeted menu mutation checks fail as expected.
- [ ] Commit/push this follow-up and verify Pages. Existing safe-auth blocker remains; GitHub connector is unsupported in this session and no PAT should be shared here.

## Session 9 (2026-11-29) — checkout preview, 3-column product detail, 3D/AR models

- [x] Restored `NEXT-DAY DELIVERY` in the separate `Categories` dropdown without a guessed icon; kept standalone `Shop` link in both nav surfaces.
- [x] Added three-column product detail overlay (featured still photo, interactive 3D viewer + variant/qty/cart/Buy Now/AR actions, scrollable gallery with zoom lens + verified catalog specifications without unconfirmed warranty/lifespan/delivery figures).
- [x] Mapped 22 local `.glb` and `.usdz` assets from `Ahmed-Sleem/3d-furniture@aba7341e19aed82eb4950b729de4cd858f210a43` across all seven products and variants, with Apple Quick Look, Android Scene Viewer, and WebXR hit-test AR controls.
- [x] Added frontend-only `checkout.html` offering COD, InstaPay, and Visa/Mastercard preview choices without requesting card numbers/CVV or simulating order submission.

## Session 10 (2026-11-29) — delta unpack, chain-gap fixes, PR push & merge

- [x] GAP-010 (Pages workflow `.github/workflows/pages.yml` updated on `origin/main` at `20ec2ef`): Resolved by Ahmed on GitHub (`cp index.html checkout.html dashboard.html _site/` + `cp -R assets _site/assets`), publishing `checkout.html` and `assets/` on GitHub Pages.

## Session 11 (2026-11-29) — checkout notice removal, full-bleed card cropping & product page redesign

- [x] Checkout (`checkout.html`): Removed `"Prototype only: payment options are display choices, not active payment services. No payment is taken."` and unused `.notice` styling; enforced by `tests/checkout.test.js` and `scripts/verify_project.py` (break-checked).
- [x] Main website cards (`index.html`, `checkout.html`, `assets/product-images/gallery.{json,js}`): Replaced letterboxed `object-fit: contain` + `26px` card padding with edge-to-edge `1.24` aspect-ratio `object-fit: cover` thumbnails and mathematically centered per-product focal framing (`thumbPos`, `thumbOrigin`, `thumbScale`) across shop cards, room cards, search results, cart drawer, and checkout line items.
- [x] Product detail page (`index.html`, `assets/product-details.js`, `assets/product-images/gallery.{json,js}`): Locked `#ov`/`#oc`/`.rf-product-layout` to `100dvh` with zero whole-page scroll/scrollbar so only `.rf-details-column` scrolls on desktop (`> 760px`); replaced left panel with a full-bleed `100dvh` borderless/paddingless closeup photograph (`gallery.closeup`); made the 3D stage frameless and transparent with enlarged camera frustum (`pv.cfg`) and wheel zoom; reordered `.rf-details-column` strictly as Header -> bigger edge-to-edge labelless image slideshow -> Description -> Interactive gold-bar stats (`cm`/`m` unit switch, variant-reactive spatial scale bars, interactive craft/profile bars, truthful delivery/warranty ledger, and care accordions). All 22 checks + 6 break-checks pass.
- [x] GAP-012 (Central verifier coverage for `checkout.html`, external JS, and 3D model/gallery catalogs): Extended `scripts/verify_project.py` to require `checkout.html` + favicons, syntax-check all 6 inline and 4 external JS scripts, enforce `gallery.js`/`gallery.json` and `models/catalog.js`/`models/catalog.json` parity, and validate all 22 `.glb`/`.usdz` byte sizes, SHA-256 digests, and binary headers. Break-checks observed failing (exit 1) and passing after restoration.
- [x] GAP-011 (Double width-scaling of variant-specific 3D `.glb` models in Three.js viewer and WebXR AR): Added `variantScaleX(p, vi, files)` and ID-aware `modelVariant(id, vi)` in `index.html`, wired into `openP`, `selV`, and `requestAR` so pre-scaled variant `.glb` assets (`right-bed-full.glb`, `right-bed-queen.glb`, `couchy-200.glb`, `drobe-3-180.glb`) render and place in AR at 1:1 metric width (`sx = 1`) while preserving fallback `v.sx` when sharing a base `.glb`. Added VM execution regression test in `tests/product-details.test.js`; both double-scale and fallback-scale break-checks observed failing (exit 1) and passing after restoration.

## Session 12 (2026-11-29) — pre-edit snapshot archive, 2-column product page with Photo/3D toggle, Intro-grade 3D shadow & splash, Right Bed hero, and cohesive checkout

- [x] Pre-edit version archive (`versions_archive/2026-11-29_05-36-54_Cairo/`): Archived exact byte-for-byte pre-edit copies of `index.html`, `checkout.html`, `dashboard.html`, and all catalog/detail/gallery/model manifests at commit `218cad852e7c32174b755697d79e9bfc7f304c64` with SHA-256 verification enforced in `scripts/verify_project.py` (break-checked). Confirmed `_working_docs/{AGENT_RULES,CHUNKING_MECHANISM,CODE_ASSET_REUSE_MECHANISM}.md` and `docs/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md` are saved and verified.
- [x] Zero demo/preview/prototype wording (`index.html`, `checkout.html`): Removed all remaining `"preview"` / `"demo"` / `"prototype"` labels across `index.html` and `checkout.html`; enforced via negative-lookbehind regex in `tests/checkout.test.js` and `scripts/verify_project.py` (break-checked).
- [x] Right Bed hero & thumbnail (`assets/product-images/gallery.{json,js}`): Promoted `assets/product-images/right-bed/right-bed-mattress-front.jpeg` to `hero` and `images[0]` with calibrated crop framing (`thumbPos: "50% 80%"`, `thumbOrigin: "50% 96%"`, `thumbScale: 1.28`), verified across storefront cards, Bedroom room card, cart, and checkout summary.
- [x] Product view 3D shadow realism & loading splash (`index.html`): Enabled `THREE.VSMShadowMap` directional cast shadows + `THREE.ShadowMaterial` floor plane (`pv = new V(c, 1, 1); pv.autoFloor = 1`) grounded dynamically under each model's feet (`this.floor = -m.userData.hh * bVal; this.look = 0`), matching Intro hero shadow quality; wired `GLTFLoader` download progress into a branded `#rf3dSplash` loading screen that remains visible (`aria-busy="true"`) until `pv.show(...)` resolves and renders its first shadow-mapped frame.
- [x] Adaptive 2-column editorial product page + high-mounted `Photo` ↔ `3D Object` toggle (`index.html`, `assets/product-details.js`): Removed the old closeup side image column; built the responsive 2-column layout (Left column: gallery thumbnails at top + finish swatch, variant sizes, quantity/total, AR controls, and interactive spatial scale & craft bars below; Right column: primary hero stage with high-mounted `#rfStageToggle` switching seamlessly between Photo mode with hover zoom lens and 3D Object mode, plus the elevated white `#rfDetailsCard` below with title, dynamic price, `Add to cart`, `Buy now`, synced bookmark/save toggle, overview, care accordions, and specifications); mobile (`< 768px`) reorders naturally via `display: contents`.
- [x] Cohesive checkout redesign + payment icons (`checkout.html`): Rebuilt `checkout.html` in RIGHT FURNITURE's exact `Inter` + `--bg`/`--g1`/`--ink`/`--acc`/`--foil` design language with frosted `.gl` header, dark `--ink` footer, inline cart quantity adjustment, and crisp vector icons for **Visa**, **Mastercard**, **InstaPay** (from `assets/brand/instapay-logo-original.svg`), and **Cash on delivery**, while maintaining truthful pre-backend non-submission behavior.

## Session 13 (2026-11-29) — ultra-minimal unified product page refinement

- [x] Unified single-page surface without top menu bar or color/border split (`index.html`): Removed `<header class="rf-pdp-top">`, its darker header background/border, and the left-column `border-right` divider so the entire `#ov` product page renders on one continuous `var(--bg)` (`#faf8f4`) surface matching the storefront, with quiet `RIGHT FURNITURE / Category` navigation at top-left and a floating `.cb.rf-corner-cart` pill beside `.cl` at top-right.
- [x] Removed `"Gallery"` & `"1 / 4"` counter (`index.html`): Removed `.rf-panel-head` and `#rfThumbCount` completely so only the thumbnail images exist.
- [x] Non-scrollable Left Column (`overflow: hidden`, zero scrollbar) + 2-row horizontal-in-place thumbnails + buying options only (`index.html`): Locked `#rfLeftCol` to `overflow: hidden` with fluid `dvh`-aware spacing (plus compact landscape `<560px` height safety and `<760px` stacked mobile order); styled `#rfGalleryThumbs` as a 2-row horizontal grid (`grid-template-rows: repeat(2, ...); grid-auto-flow: column; overflow-x: auto; scrollbar-width: none`) with dynamic `--cols` (`2`, `3`, `2.75`) and vertical-wheel-to-horizontal scroll in place; placed ONLY Finish swatch, Size variants, Quantity stepper + `#rfActionTotal`, `Add to cart`, `Buy now`, and `#rfSaveBtn` beneath the 2-row thumbnails.
- [x] Uncropped Right-Column stage + still main image + scrolling bottom Details Card with integrated craft prose (`index.html`): Fixed `#rfGalleryFrame` (`display: flex; align-items: center; justify-content: center; overflow: hidden`) and `#rfGalleryImage` (`min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain`) so portrait, square, and landscape furniture photos appear 100% uncropped; kept `.rf-main-stage` still (`flex: 0 0 ...`) while `#rfDetailsCard` (`flex: 1 1 auto; min-height: 0; overflow-y: auto`) scrolls underneath (with desktop `wheel` forwarding from the photo stage to `#rfDetailsCard`); removed `.rf-prof-note` / `.rf-scale-note` callout boxes and wove all craft/material notes (`profile.map(r => r.note).join(" ")`) into normal `.rf-detail-craft` prose alongside Specifications, `cm`/`m` Dimensions, and Care accordions.
- [x] Animated circular `AR` button beside `Photo` / `3D` toggle (`index.html`): Placed circular `38×38` `AR` (`#rfQuickLook` / `#rfArButton` with `.rf-ar-badge`) and `Reset` (`#rfModelReset`) orbs right beside `#rfStageToggle` inside `.rf-stage-cluster`, spring-animating smoothly into view (`data-stage-mode="3d"`) when switching to `3D` and collapsing cleanly in `Photo` mode. Enforced across `tests/product-details.test.js` and `scripts/verify_project.py` (7 mutation break-checks verified `exit=1 -> exit=0`).

## Session 14 (2026-11-29) — black-on-white circular Inter `R` favicon, resizable 2-column split product page & backend-ready buy dock

- [x] Pre-edit version archive (`versions_archive/2026-11-29_15-17-11_Cairo/`): Archived byte-for-byte pre-edit copies of `index.html`, `checkout.html`, `dashboard.html`, brand icons, and catalog/detail/gallery/model manifests with SHA-256 verification enforced in `scripts/verify_project.py`.
- [x] Brand favicons (`assets/brand/{favicon.svg,favicon.png,apple-touch-icon.png}`): Updated active favicons to crisp `#000000` `Inter 800` `'R'` vector glyph inside a `#ffffff` circle while preserving `favicon-original.svg`.
- [x] Resizable 2-column desktop split + mobile sticky `#rfBuyDock` + backend-ready `productId`/`variantId` (`index.html`, `checkout.html`): Added `#rfSplitHandle`, fixed Finish-free `#rfBuyDock`, and Backend Phase 6/7 `resolveCartLine` (`1..20` qty cap, `data-product-id`/`data-variant-id`, `inStock` hooks).

## Session 15 (2026-11-29) — intro & shop card cleanup, systematic room category covers, and product page split reset / adaptive stage / full-width right-column bars

- [x] Pre-edit version archive (`versions_archive/2026-11-29_15-56-47_Cairo/`): Archived byte-for-byte pre-edit copies of 12 website/asset/manifest files from commit `c91cdb2867b812c9c3bd4f19c8c88a219d74c76b` with SHA-256 verification enforced in `scripts/verify_project.py`.
- [x] Intro `"Drag to rotate"` & shop card `3D` badge removal (`index.html`): Removed `#hint` / `.hint` from `<header class="hero">` (and `$("#hint")` inside `hv.onI`) and removed `.d3` from shop product cards.
- [x] Room category covers (`assets/room-covers/*`, `index.html`): Unpacked `rooms.zip.txt` cleanly, installed `living-sunlit-lounge-suite.jpeg`, `bedroom-sunlit-suite-bed-wardrobe.jpeg`, and `dining-sunlit-beechwood-table-set.jpeg` + `assets/room-covers/manifest.csv` (verified in `scripts/verify_project.py`), and wired `ROOM_COVERS` into `#rm` (`Living`, `Bedroom`, `Dining`).
- [x] Product page split reset on every `openP` (`index.html`): Removed `sessionStorage` `rf-pdp-split` carryover and reset `rfSplitPct = RF_DEFAULT_SPLIT` (`60%`) on every `openP()` (`[36%, 76%]` clamp).
- [x] Maximized adaptive Photo & 3D stage (`index.html`): Expanded `.rf-gallery-frame img` (`width: 100%; height: 100%; object-fit: contain`) with overlaid `.rf-crumb` / `.rf-stage-bar` and upgraded `getModel` (`m.userData.sz = s`), `V.show`, and `pv.cfg` with perspective frustum fitting (`sw*.5/(t*a*.84)`, `sh*.5/(t*.8)`) so both photos and 3D models fill the stage and resize continuously while dragging `#rfSplitHandle`.
- [x] Full-width right column & restored gold bar studios (`index.html`): Synchronized `#rfDetailsCard` and `#rfBuyDock` widths via `--rf-rpad` + `syncRightDockWidth()` (`--rf-sbw`) and rendered 100%-width Header (`<h2>`, `#rfDetailPrice`, `#rfHeadDim`, `d.extraMetric`), Overview, `Dimensions & scale` (`#rfDimBars`), all 4 per-product `Craft & material profile` gold bars (`#rfProfList` + `.rf-detail-craft` notes), `Specifications`, and Care accordions. Enforced across `tests/product-details.test.js` and `scripts/verify_project.py` (5 mutation break-checks verified `exit=1 -> exit=0`).

## Session 16 (2026-11-29) — checkout PCI-note removal, clean repo brand logo integration & sizing, and integrated single-page checkout

- [x] Pre-edit version archive (`versions_archive/2026-11-29_16-29-22_Cairo/`): Archived byte-for-byte pre-edit copies of 14 website/brand/manifest files from commit `93f584e95fda86e2db4db8ef1d4edfdf8e48132f` with SHA-256 verification enforced in `scripts/verify_project.py`.
- [x] Checkout PCI security-note removal (`index.html`, `checkout.html`): Removed `.co-sec-note` (`"For security, card payments redirect to our PCI-compliant payment provider once order processing is active."`) completely; enforced in `tests/checkout.test.js` and `scripts/verify_project.py` (break-checked).
- [x] Clean repo brand logo SVGs & responsive placement (`assets/brand/{logo.svg,logo-dark.svg,README.md}`, `index.html`, `dashboard.html`, `checkout.html`): Preserved `logo-original.svg` byte-for-byte, stripped raster-trace `#ffffff` fringe paths & edge slivers, cropped `viewBox="20 14 1524 307"`, and wired optically sized light (`logo.svg`) and dark (`logo-dark.svg`) marks across every header, splash, PDP breadcrumb, checkout header/footer, and dashboard surface while keeping `.bn` behind the 3D hero stage intact.
- [x] Integrated single-page checkout (`index.html`, `checkout.html`, `tests/checkout.test.js`): Embedded `<section id="coView" hidden aria-label="Checkout">` inside `index.html` (`body.cop`, `openCheckout`, `closeCheckout`, `renderCheckoutSummary`, `checkoutIdempotencyKey` per `(cart + paymentMethod)` for `P7.2`, `#checkout` hash + `popstate`/`hashchange` + `hideSplash(1)` bypass, and `hv.on=0` WebGL pause), unified cart + checkout onto one single source of state, and converted `checkout.html` into an instant query-preserving redirect bridge to `./#checkout`.

## Session 29 (2026-11-29) — supplied product-cutout intro replacement

- [x] GAP-013 (Intro replacement): The active Scattered Prints intro is replaced with the supplied product-cutout showcase. Five source-exact local WebPs are hash/dimension recorded, image-gated before splash release, responsive across portrait/landscape layouts, keyboard/touch/pointer/reduced-motion accessible, and isolated from the storefront’s real commerce/PDP behavior.
- [x] Integrity evidence: pre-edit `versions_archive/2026-11-29_20-44-43_Cairo/` is SHA-256 verified by the central verifier. Removing the required `tri.webp` cutout intentionally failed verification; restoration returned all 32 Node subtests and inventory checks to PASS.
- [ ] Post-publish visual confirmation: inspect the deployed GitHub Pages intro on a real desktop and phone browser after the PR is merged. Local static smoke and JSDOM runtime validation passed, but this Arena environment did not have Chromium/Playwright for screenshots.

## Session 18 (2026-11-29) — runtime-only deployment layout, supplied cutouts, and footer/control repair

- [x] Created the requested two-area repository contract. `runtime/` is the complete static document root and contains exactly `index.html`, `checkout.html`, `dashboard.html`, and `assets/`. All history, source-reference material, snapshots, development scripts/tests/governance, and documentation are in `archive-extras/`; the required root `.github/` workflow is the only automation exception.
- [x] Preserved the mandatory pre-edit archive at `archive-extras/pre-edit-snapshots/2026-11-29_21-25-10_Cairo/` and now SHA-256-verify it alongside the earlier `archive-extras/version-snapshots/` records.
- [x] Replaced all five active intro cutouts with WebP derivatives of the user-supplied transparent PNGs. The manifest records the original archive digest, source filename/hash, alpha-aware crop metadata, conversion parameters, output bytes, dimensions, and SHA-256 digest. Original uploaded PNGs and macOS ZIP metadata were not committed or deployed.
- [x] Moved the intro counter, progress line, and previous/next buttons to a center-aligned control group on desktop and portrait layouts. Preserved the thumbnails, swipe, arrow-key, accessible labels, and reduced-motion behavior.
- [x] Removed the final footer's fixed 36px trailing padding and retained explicit `#coView[hidden]{display:none!important}` so the hidden checkout cannot reserve a full empty viewport after the footer.
- [x] Updated Pages to copy `runtime/.` only. The central verifier enforces the two-area root, runtime-only payload, snapshot and asset integrity, and the Pages copy boundary; 34 Node subtests and the legacy source-inventory verifier pass.
- [x] Intentional regression checks: changing centered controls, tampering with a cutout byte, and adding a stray root file each failed its relevant test; every mutation was restored byte-for-byte.
- [ ] Dashboard remains a frontend-only mock. Before real staff use on a VPS, add server-side authentication/authorization and the backend described in `archive-extras/documentation/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md`.
- [ ] Real-browser/physical-device visual review and deployment confirmation remain required after merge because Chromium/Playwright is not installed in this environment.
- [ ] Publication blocker (recorded 2026-11-29): local commit `b1dcb4c` could not be pushed because GitHub rejected the Pages workflow update: the connected GitHub App lacks `workflows` permission. No remote branch, PR, Pages deployment, or live-site claim has been made for this task; reconnect/authorize GitHub with workflow permission, then push this exact branch and verify the run.

## Session 19 (2026-11-29) — intro product identity and fit correction

- [x] GAP-013 (Intro names did not match the supplied visual cutouts; the desktop upcoming-piece rail and product stage could clip at the lower edge): Direct visual inspection of all five installed alpha WebPs found a four-item cyclic source assignment. Corrected the canonical mapping to RIGHT SOFA → `476daad1…`, FLICK → `5914c331…`, COUCHY → `5e99274a…`, ETY → `d757da1b…`, and TRI → `85a81c7c…`; updated the file bytes, manifest provenance/geometry, runtime cutout contract, test expectations, and central verifier together. The shared product catalog remains the sole source of visible name/category/price text.
- [x] Reworked the intro fit rules: safe-area-aware insets now position information, center controls, and the right rail; the five desktop thumbnails are vertically centered instead of beginning at 58% height; portrait rail placement clears the controls. The layout algorithm budgets title height, product height, shadow tail, rail space, and compact viewport reservations so the rendered product/shadow floor remains within the intro rather than clipping below it.
- [x] Regression evidence: deliberately changed COUCHY’s source identity and changed the right rail back to `top:58%`; `hero-slider.test.js` failed for each mutation and passed after restoration. The focused suite and central verifier pass, including geometry checks at 1440×900, 900×768, 390×844, 844×390, and 1280×560. Runtime HTTP and artifact smoke checks returned 200 / passed for all five corrected cutouts.
- [ ] A real-browser visual/device review remains required because no Chromium, Chrome, Playwright, or screenshot-capable browser is installed locally. GAP-013 was published in PR #22 (merge `e577c5e`) and Pages run `46757343183` succeeded; live browser review remains the only outstanding confirmation.

## Session 20 (2026-11-29) — crisp intro composition and scoped footer repair

- [x] GAP-014 (the intro looked washed at the top, its title/product composition needed more equal vertical breathing room, the upcoming-piece rail was too visually dominant, and the final footer relied on a broad `footer div` rule): removed the intro's white radial wash and top-header gradient; replaced the broad footer descendant rule with a direct footer-content scope; restored deliberate in-footer safe-bottom padding without adding a separate trailing page gap.
- [x] Rebalanced the intro with one measured stage between header and bottom UI reserves. The wordmark, cutout, and ground-shadow group is mathematically centered inside that stage at desktop, portrait, compact-landscape, and short-desktop dimensions; compact viewports no longer force a 560px minimum beyond the visible small viewport.
- [x] Reduced/softened the right rail and its portrait equivalent: smaller responsive dimensions, lower base opacity (`.30`), deliberately subdued selected opacity (`.62`), muted contrast/saturation, centered positioning, and safe inset/controls clearance. Canonical COUCHY sofa / ETY dining-set identity remains covered by the shared catalog and source-provenance tests.
- [x] Reformatted the scoped intro CSS into maintainable component blocks and added regression checks for crisp overlay removal, centered measured stage, quiet selected rail, direct footer scoping, safe footer content padding, and no hidden-checkout footer gap. Four deliberate regressions failed and were restored; full verifier passed (34 Node subtests, inventory/image integrity, JS syntax).
- [ ] Session 20 was published in PR #23 (merge `f39d7d6`) and Pages run `46759648924` succeeded. Real desktop and mobile browser review remains required because browser automation is unavailable in this workspace.

## Session 21 (2026-11-29) — remove the final footer trailing gap

- [x] User-confirmed footer issue: the blank space was below the dark footer's visible content. The non-safe-area `clamp(34px,5vw,64px)` final `.fi` bottom padding introduced in Session 20 was the cause; it was removed.
- [x] Retained only `env(safe-area-inset-bottom,0px)` through `max(0px, ...)`, so desktop/ordinary screens have no fixed footer tail while devices with a physical home-indicator inset remain safe. The scoped `footer > .fi` rule, footer component layout, and hidden checkout contract remain intact.
- [x] Updated repository-layout and central-verifier assertions to require the zero fixed spacer. A deliberate 36px spacer failed the focused test and was restored; full verifier passes (34 Node subtests).
- [ ] Session 21 was published in PR #24 (merge `3752c45`) and Pages run `46772057915` succeeded. Real desktop and phone browser inspection remains required.

## Session 22 (2026-11-29) — eliminate light root canvas after the footer

- [x] Deep source audit found no normal-flow element after `footer#why`: checkout follows it but is `hidden` with `display:none!important`, and all later storefront overlays are fixed/hidden. Intro selectors remain scoped to `#intro`; no matching selector can style the footer.
- [x] The terminal browser canvas was still light because `html` had no dark terminal background while `body`/storefront uses `--bg`. Added a dark root canvas (`html { background: var(--ink) }`) and `body { min-height: 100dvh }`, making any terminal/overscroll region continuous with the final dark footer without introducing layout height, padding, or a fake spacer.
- [x] Added central/root-layout assertions for the terminal canvas, body viewport minimum, hidden checkout, scoped footer, and no fixed footer spacer. Deliberately restoring a light root canvas failed `repository-layout.test.js`; full verifier passed.
- [x] Session 22 was published in PR #25 (merge `f69fae2`) and Pages run `46785150990` succeeded. Real desktop and phone browser inspection remains required because browser automation is unavailable in this workspace.

## Session 23 (2026-11-29) — restore Why-us footer geometry and contain terminal overscroll

- [x] GAP-017 (the Why-us heading/cards were dimensionally corrupted, with circular icon holders able to become oval): Found the surviving legacy `footer div{display:flex;gap:22px}` selector. It styled every nested footer `div`, including the heading block and each feature-card content container, overriding the intended component flow and allowing flex shrink to distort fixed-height icon holders.
- [x] Removed the global footer-descendant selector. The final footer now gives each component explicit ownership: block heading, grid feature list, vertical feature cards, and the existing scoped link/copyright rows. Icon holders use `58px` logical inline/block minimums, `aspect-ratio:1`, no flex shrinking, and a fixed `26px` SVG, so they remain circular at narrow card widths.
- [x] Added `overscroll-behavior-y:none` to the document/root body contract. The dark root remains only a terminal fallback; normal terminal overscroll is suppressed instead of presenting a large color-matched empty extension after the footer.
- [x] Regression coverage rejects every broad `footer div` selector and requires the isolated heading/card/icon geometry plus the overscroll contract. Deliberately reintroducing the legacy descendant selector failed the focused test, then restoration passed; full verifier and HTTP/runtime-artifact checks pass.
- [x] Session 23 was published in PR #27 (merge `d24f718`) and Pages run `46787429307` succeeded. Real desktop and phone browser inspection remains required because browser automation is unavailable in this workspace.

## Session 24 (2026-11-29) — tighten the final footer rows

- [x] GAP-018 (a remaining small visual gap below the Shop / Rooms / Top row and final copyright row): The final footer still used a fixed `44px` desktop / `30px` mobile lower padding on the brand-links row, plus an uncapped bottom safe-area value. These were now the only intentional tail-space sources after the geometry repair.
- [x] Reduced the lower links-row separation to a responsive 16–24px desktop gap and 16px mobile gap. Capped the terminal safe-area padding at 12px; ordinary screens retain zero terminal padding while devices with an inset keep only a minimal suitable clearance.
- [x] Updated focused and central footer contracts. Deliberately restoring the former 44px footer-row padding failed the focused layout test; full verifier and runtime HTTP/runtime-artifact checks pass.
- [x] Session 24 was published in PR #29 (merge `337a6d3`) and Pages run `46788278488` succeeded. Real desktop and phone browser inspection remains required because browser automation is unavailable in this workspace.

## Session 25 (2026-11-29) — simplify the phone intro controls

- [x] GAP-019 (the product-cutout intro could visually overlap on phone-sized layouts): The portrait layout placed five small selectable images between the product information panel and previous/next controls. The thumbnails were optional because swipe, timed cycling, keyboard navigation, the count/progress indicator, and explicit previous/next controls already select every showcased piece.
- [x] Hid only the visual thumbnail rail at `max-width:700px`. Desktop and tablet retain the quiet adaptive rail; phone layouts retain the product information, price/shop action, count/progress, previous/next controls, and swipe behavior without the competing row of thumbnails.
- [x] Added CSS/central-verifier contracts for the phone-only hidden rail. Deliberately making the rail visible at the phone breakpoint failed `hero-slider.test.js`, then restoration passed; all viewport-stage geometry tests, full verifier, and runtime checks remain green.
- [x] Session 25 was published in PR #31 (merge `f90f364`) and Pages run `46955585810` succeeded. Real portrait and landscape phone browser inspection remains required because browser automation is unavailable in this workspace.

## Session 26 (2026-11-29) — remove intro catalog type/finish labels

- [x] GAP-020 (the intro caption’s top line showed catalog metadata such as `Sofa · Blue`): Removed the generated visual `small` metadata node and its dedicated styling from every product-cutout intro caption. The shared catalog remains the source for product identity and semantic category context, but type, color, finish, and material labels are no longer displayed in the intro.
- [x] Retained the product name wordmark, editorial description, price, and Shop this piece action at every viewport. Product-category context remains in non-visual image alternative text and concise live navigation announcements; product cards/details/catalog data are unchanged.
- [x] Updated focused and central contracts to require exactly description plus action/price content in the intro caption. Deliberately restoring a visible metadata node failed `hero-slider.test.js`, then restoration passed; full verifier and runtime checks pass.
- [x] Session 26 was published in PR #33 (merge `1cbf04d`) and Pages run `46959939959` succeeded. Real desktop, tablet, and phone browser inspection remains required because browser automation is unavailable in this workspace.

## Session 27 (2026-11-29) — Product-image delivery and PDP critical-path optimization

- [x] Product opening now keeps the visible full-resolution WebP hero at `fetchpriority="high"` while retaining the exact existing gallery assets and JPEG fallbacks; no visual-quality reduction or catalog/gallery change was made.
- [x] Shop and search product controls attach **intent-only** warmups on hover, keyboard focus, and touch intent. The warmup is a deduplicated low-priority WebP image prefetch, never a page-load bulk gallery request.
- [x] Optional warmups are disabled when `navigator.connection.saveData` is enabled or the effective connection is `slow-2g`, `2g`, or `3g`.
- [x] A product gallery queues only its immediate next full WebP after the current visible hero has loaded and an idle slot is available; closing the PDP cancels queued neighbor work.
- [x] The Photo default no longer injects the 641,907-byte Three.js runtime during `openP()`; 3D and AR retain their demand-driven loader paths.
- [x] Regression coverage includes URL/quality selection, deduplication, deferred scheduling, connection gating, high-priority hero retention, and no-3D-on-Photo-open contracts. Deliberate prefetch and hero-priority mutations failed as expected and were restored.
- [x] Publication: PR #35 merged the image-path optimization into `main` at `ee99ee7978581e89f7f2f88607a937058f520c63`; Pages run `46962277229` completed build and deploy successfully.
- [ ] Production follow-up: inspect the deployed experience on a real desktop and phone network, including a normal connection plus Data Saver/slow-network behavior. Browser automation is not available in this workspace.

## Session 28 (2026-11-29) — PDP-photo reliability correction after field report

- [x] Reverted the speculative card/search/adjacent-gallery prefetch path after the user reported slower opens and blank PDP visual stages. No optional product-image request now runs before the visible photo request.
- [x] The selected PDP photo is explicitly eager and high-priority. If its full WebP fails, the renderer immediately retries that exact gallery image's original JPEG fallback; all seven hero WebP/JPEG pairs returned HTTP 200 from the local runtime smoke server.
- [x] The default Photo stage still avoids the optional Three.js download; 3D and AR remain demand-driven.
- [x] Added regression coverage for high priority, eager load, JPEG recovery, and the removal of speculative warmup helpers. A deliberate removal of the `error` recovery listener failed the focused contract before restoration.
- [x] Publication: PR #37 merged the PDP-photo reliability correction into `main` at `d7078664597283047c1ccfd887c262b55a3d2cc4`; Pages run `46965748827` completed build and deploy successfully.
- [ ] Production follow-up: confirm the corrected PDP photo stage on desktop and phone browser/device hardware after deployment. Browser automation remains unavailable in this workspace.

## Session 29 (2026-11-29) — Responsive PDP image-candidate delivery

- [x] Chose browser-native responsive image selection rather than downloading a low, then medium, then full image in sequence. Sequential swaps spend bandwidth on files that are immediately discarded and can again delay the selected product photo.
- [x] Added 480w and 800w high-quality WebP PDP candidates for all 28 gallery images, retaining each existing full WebP as the quality ceiling and original JPEG as error recovery. The browser receives one candidate through `srcset`/`sizes` based on viewport and device pixel ratio.
- [x] The responsive candidate sets total 372,788 bytes at 480w, 900,110 bytes at 800w, and 1,420,936 bytes at full size across the catalog. Every 480w candidate is smaller than its 800w counterpart, which is smaller than its full WebP.
- [x] The active PDP image remains eager/high priority with explicit intrinsic dimensions, and the hidden 3D-stage image no longer creates a duplicate photo request.
- [x] `archive-extras/development/scripts/build_pdp_image_variants.py` deterministically rebuilds all 56 derivatives and synchronizes `gallery.json`/`gallery.js`; central verification now checks their presence, WebP signature, ordering, and the no-speculation photo path.
- [x] Publication: PR #39 merged the responsive PDP-candidate implementation into `main` at `35876aa45752af5f69201eaf69266564ca4e0c21`; Pages run `46969750413` completed build and deploy successfully.
- [ ] Production follow-up: verify the browser-selected candidate in desktop/mobile DevTools (including DPR 1/2/3) and visually compare the 480w/800w/full photo stage on physical devices after deployment.

## Session 30 (2026-11-29) — User-selected progressive PDP photos and full-width visual stage

- [x] GAP-021 (PDP progression behavior): Replaced the browser-selected `srcset` strategy at the user’s direction. Each product photo now displays its light 480w WebP first; only after it has loaded and received an animation frame does the browser start the 800w candidate, then the full WebP. A completed old request cannot replace a newly selected gallery photo; JPEG remains the initial-WebP recovery path.
- [x] GAP-022 (PDP visual grid leak): The home-page global `section` rule applied `margin:auto`, `max-width`, and large padding to the product page’s `<section>` elements. The left grid item consequently shrink-wrapped instead of stretching with the splitter, and the right-card sections inherited large unwanted gaps. Scoped PDP resets now restore track stretching/flush card sections without changing home, cart, search, or checkout sections.
- [x] GAP-023 (photo/3D fit): Named conservative 3D framing constants reserve canvas room for every model and its shadow; close-up photos now use cover only when no axis loses more than 20%, otherwise contain. Normal/dimension images retain fully visible furniture bounds with at least 3% bbox padding.
- [x] Validation: full project verifier PASS (35 Node subtests), all 112 candidate/fallback PDP sources returned 200 in the served runtime, static six-viewport/split matrix passed 432 normal/dimension photo fits and 72 close-up crop checks, and two deliberate production regressions failed their guards then restored cleanly.
- [x] Publication: PR #41 merged Task 30 at `1b18e77803040ab89c9876a272f9ea4d905f7dd1`; GitHub Pages run `47004049398` completed its build (11s) and deploy (9s) successfully. The Pages API remains configured for workflow publishing at the existing public URL.
- [ ] Browser evidence gap: this sandbox has no installed Chromium/Chrome/Firefox or Playwright browser binary, so the requested real-renderer screenshots, actual canvas-pixel measurements, drag/zoom visual check, mobile touch emulation, console check, and before/after screenshot comparison remain required on a browser-equipped machine after deployment.

## Session 31 (2026-11-29) — Custom Furniture & Spaces consultation front end

- [x] GAP-024 (Discoverability/intent capture): Added a responsive, accessible `Custom Furniture & Spaces` service surface after Rooms and before Shop. It covers exact-dimension adaptations, brand-new pieces, and complete home/commercial furnishing, with matching desktop/mobile navigation, footer, and selected-PDP entry points.
- [ ] GAP-025 (Deliberately deferred backend consultation lead pipeline): The new dialog has one validated `consultation` request shape (`source`, optional `productId`, name, normalized mobile, intent, project type, and brief) and a deliberately empty `RF_CUSTOM_CONSULTATION_ENDPOINT`. Until a real authenticated backend and dashboard lead/order workflow exist, it neither sends nor saves customer details and cannot confirm a call. Follow-up: accept the shape server-side, create a staff-visible consultation/order lead, protect dashboard access, and have the team contact the customer to arrange the conversation. Status: OPEN by scope, not represented as live in the UI.
- [x] Regression proof: changing the explicit “does not send or save your details” boundary made the focused consultation contract fail; it was restored byte-for-byte. Focused navigation tests, full central verification (36 Node subtests), inline/external JS syntax checks, static HTTP smoke (7 `200` routes), and whitespace checks pass. Browser visual automation remains unavailable in this sandbox.
- [x] Publication: implementation PR #43 merged to `main` at `afd8bbaf354fc20b3c05996b302cf7059e4cec3c`; GitHub Pages run `47085602364` completed build and deploy successfully. The only annotation was GitHub’s non-blocking Node.js 20 action-runtime deprecation notice.

## Session 32 (2026-11-29) — Custom Furniture & Spaces placement correction

- [x] User-directed composition correction: moved the single existing Custom Furniture & Spaces surface into the shop flow, directly after the product grid/View-all control and immediately above the “Rooms worth coming home to.” newsletter. The nested section explicitly resets inherited global section width, margin, and padding so it aligns with shop content rather than gaining a second horizontal gutter.
- [x] The focused and central contracts now require that exact order, one service instance, geometry reset, and continued all-products hiding behavior. Temporarily restoring the old pre-Shop position made the focused contract fail; source was restored byte-for-byte.

## Session 33 (2026-11-29) — Minimal Custom Furniture & Spaces call request

- [x] GAP-026 (minimal service surface): Replaced the tall multi-path Custom Furniture & Spaces panel with a compact, newsletter-aligned dark surface and exactly one visible home action: **Book a call**. The single dialog description still covers tailored pieces, new designs, and complete spaces without requiring the customer to classify their request.
- [x] GAP-027 (honest pre-backend call UI): Reduced the native dialog to required name and mobile fields. Removed intent, project-type, and brief inputs, plus the prominent technical disabled-form wording. A concise availability message makes clear that call requests are not connected and details will not be sent; no unavailable flow can claim a booking or a received request.
- [x] The future endpoint seam, selected-PDP `productId`, source, Eastern-Arabic-digit normalization, mobile validation, accessible status, and non-persistence/non-transmission boundary remain intact. Removed visible classification fields map to neutral generic values: `intent:"general"`, `projectType:null`, and `brief:""`.
- [x] Regression proof: temporarily replacing the sole home **Book a call** action with the old request wording made the focused consultation contract fail; source was restored byte-for-byte. Full Node coverage (36 tests), central verification, JS parsing, whitespace check, credential-pattern scan, and a seven-route static runtime smoke pass. Browser visual automation remains unavailable in this sandbox.
- [x] Publication: PR #46 merged the minimal call-request UI into `main` at `1d7bd87fea1b5b2e5f83f702d25d1247db5cddfc`; GitHub Pages run `47093396443` completed build (11s) and deploy (8s) successfully. The only annotation was GitHub’s non-blocking Node.js 20 action-runtime deprecation warning.

## Session 34 (2026-11-29) — Distinguish the Custom Furniture & Spaces surface

- [x] Replaced the Custom Furniture & Spaces panel’s duplicate dark newsletter treatment with a compact warm editorial card: a restrained gold frame, soft circular accent, ink content, and a separated dark **Book a call** action. The adjacent newsletter remains the sole dark subscription panel.
- [x] Preserved the single CTA, one section, Shop → Custom → newsletter order, all-products hiding, dialog, source/product context, and pre-backend honesty boundary.
- [x] Focused/full contracts, central verification, static seven-route smoke, whitespace checks, and a deliberate regression proof pass. Restoring the old dark treatment caused the focused contract to fail before byte-identical source restoration. Browser visual automation remains unavailable in this sandbox.
- [x] Publication: PR #48 merged the distinct Custom surface into `main` at `66911df4b9b88dedcaf1d6ea392409def3b26066`; GitHub Pages run `47104634315` completed build (23s) and deploy (11s) successfully.

## Session 35 (2026-11-29) — Remove the Custom call-action divider

- [x] Audit correction: removed the unneeded vertical rule beside the Custom Furniture & Spaces **Book a call** action. Its narrow-layout top-rule counterpart was removed too, leaving the intentional warm card frame and natural grid spacing without an unexplained separator.
- [x] Kept the compact layout, one CTA, responsive full-width phone action, service order, dialog, PDP context, and backend-deferred behavior unchanged.
- [x] Focused/full contracts, central verification, static seven-route smoke, whitespace/credential checks, and a deliberate regression proof pass. Reintroducing the CTA divider caused the focused contract to fail before byte-identical source restoration. Browser visual automation remains unavailable in this sandbox.
- [x] Publication: PR #50 merged the divider correction into `main` at `48a0c217dc5763e5ed10d307de3078fd7a6962a1`; GitHub Pages run `47403091356` completed build (22s) and deploy (11s) successfully. The only annotation was GitHub’s non-blocking Node.js 20 action-runtime deprecation warning.

## Session 36 (2026-11-29) — GUI and backend-readiness audit (no backend started)

- [ ] GAP-028 (Checkout truthfulness): The current static checkout collects contact/address/payment selections and only after valid submit says checkout is inactive. No order/payment is made, but the pre-submit presentation still describes active encrypted/hosted payment choices. Before live commerce, either replace/hide the unavailable action clearly or implement the complete server-authoritative order/payment flow. No checkout data may be sent or saved before then.
- [ ] GAP-029 (Newsletter scope/truth): The current phone newsletter stores values only in `localStorage["rf-subscribers"]` while saying the number is “on the list”; it cannot subscribe a customer or inform staff. The backend plan instead specifies email double opt-in. Owner must choose phone, email, or both and then align UI copy, consent/privacy/legal requirements, data model, confirmation/unsubscribe, rate limiting, and export.
- [ ] GAP-030 (Dashboard security boundary): `runtime/dashboard.html` remains a public frontend-only mock. Its fake `API.login` accepts any nonempty credentials and `rf-admin` is only a local-storage marker; generated demo data and mutating controls must never be used as staff operations. Before staff use, server-side authentication/session/RBAC, scoped data, audit logging, and a real API are required; keep it inaccessible or explicitly isolated as a non-production mock until then.
- [ ] GAP-031 (GUI accessibility follow-up): The shop card’s primary product open target is a clickable non-semantic `<div>` around nested buttons. Product overlay/cart drawer focus semantics and the search listbox keyboard model also need a deliberate accessibility implementation and real keyboard/screen-reader verification. Do not make a nested button-in-button workaround.
- [ ] GAP-032 (Backend plan completeness/reconciliation): The available backend checklist defines only phases 1–11 but references absent P13/P13.4/P14/P17 and Appendices A/B/C/E; its inventory is stale and omits the current Custom consultation contract. It conflicts with current `instapay` vs D12 Paymob scope and phone newsletter vs P11.2 email scope. Complete/ratify plan, schemas, decisions, and runbooks before beginning P1.
- [ ] GUI evidence limitation: static/VM checks are green, but no Chromium/Chrome/Firefox/Playwright/Puppeteer is installed. A real browser/device matrix remains required for responsive pixels, focus traversal, screen reader semantics, console/network errors, touch, 3D/AR, and PDP image progression.

## Session 37 (2026-11-29) — portable backend plan and Custom calls workflow preview

- [x] GAP-030 (Dashboard security boundary, current static scope): Removed the browser-only fake sign-in (`API.login`/`rf-admin`) rather than cosmetically relabelling it. `runtime/dashboard.html` now has an explicit **Static workflow preview** gate, generated samples only, a prominent no-live-operations warning, and no password/local-storage pseudo-session. It remains public preview material and must not receive real staff/customer data. Real staff authentication, authorization, audit logging, and API access remain a P3 prerequisite in the backend plan.
- [x] GAP-032 (Backend-plan completeness/reconciliation): Replaced the stale, incomplete Hostinger-first checklist with `RIGHT_FURNITURE_BACKEND_CHECKLIST.md` v2.0. It reconciles current runtime facts, Cloudflare-first Worker/Neon PostgreSQL and VPS/Node profiles, portable boundaries, access/JWT security, data model, payment/newsletter owner gates, recovery, monitoring, migration, and a full Custom Furniture request/appointment lifecycle. The old undefined P13/P14/P17/appendix references are gone.
- [ ] GAP-033 (Owner P0 ratification): Before any P1 backend code/account/deployment work, the owner must ratify v2.0 and answer or explicitly defer O-01 through O-09: checkout/payment/InstaPay, shipping, newsletter consent, privacy/retention, staff identity/MFA, domain/provider/backup ownership, and consultation operating process. The plan intentionally does not guess these answers.
- [ ] GAP-025 (Deferred consultation lead pipeline): The dashboard now has a tested sample Custom calls queue/detail workflow (search, filters, source/product context, notes, follow-up, and a distinct staff-only scheduling action), but it has no persistence or authenticated API. Implement only P4 after GAP-033/P0; the storefront’s empty endpoint and truthful unsent wording remain correct until then.
- [x] Session 37 publication: PR #54 merged at `7386d67480dd4747dd2e46d6dc4cea6055c0be92`; Pages run `47432609477` completed build (14s) and deploy (11s). The run has GitHub's non-blocking Node.js 20 deprecation annotation. Real browser/device review remains open.

## Session 38 (2026-11-29) — `#all` canvas correction and owner design capture

- [x] GAP-034 (`#all` dark blank-edge regression): The all-products route made `#shop` the first in-flow surface while retaining a `96px` top margin. That margin can collapse to the root canvas after the intro is hidden, exposing the terminal dark footer color above the page. Replaced it with equivalent in-flow top padding and restored the HTML root canvas to storefront `--bg`; the dark footer now owns only its own surface. A focused navigation regression test rejects the old margin/dark-root combination. Published through PR #56 (merge `0254980`) and successful Pages run `47459596223`. Browser/device visual confirmation remains required because no renderer is installed here.
- [x] GAP-033 (P0 design capture, partial): `RIGHT_FURNITURE_BACKEND_CHECKLIST.md` v2.2 and its scoped `RIGHT_FURNITURE_BACKEND_CONTRACT.md` now record the owner-decided minimal scope: no stock or Products dashboard; tax-included item prices; **EGP 1,000 flat per-order delivery**; phone-keyed customers with order/call history; COD, manual public-IPA InstaPay proof/review, and planned Paymob hosted cards; phone list/export only; exact-email Cloudflare OTP; shared staff permissions; no settings UI; private indefinite proof retention; and owner-controlled provider accounts.
- [ ] GAP-033 remains a stop gate: delivery pricing is confirmed, but IPA/recipient/QR, Paymob onboarding decision/evidence, privacy/retention and commercial text, owner account/backup setup evidence, and acknowledgement that Cloudflare browser sessions cap at one month are still required before P1 or any production data/payment work.

## Session 40 (2026-11-29) — backend readiness re-audit (documentation/test guard only)

- [x] Re-read repository/runtime publication boundaries, current backend plan/contract, governance/Minimal-Footprint rules, static checkout/Custom/newsletter seams, and dashboard sample. Confirmed `runtime/` is Pages-only, no live records are migratable, and the dashboard’s historical Product/stock mock must be replaced rather than adapted.
- [x] Re-audited official Cloudflare Access/Turnstile/Workers/R2, Neon/PostgreSQL, Paymob, InstaPay, and OWASP guidance. Recorded a compact permanent source ledger and implementation-day re-check obligation in backend checklist v3.0.
- [x] Replaced the active plan pair with checklist v3.0 and contract v1.1. Closed design gaps for Access JWT/host/CSRF, Hyperdrive/migration boundary, exact public-write defenses, payment/provider timeout recovery, Paymob canonical SHA-512 callback verification, one bounded Worker-mediated InstaPay proof with object/DB reconciliation, database immutability/transactions, refund/void visibility, PUP controls, release evidence, and sample-dashboard replacement.
- [x] Added `archive-extras/development/tests/backend-plan.test.js` and central verifier inclusion for the re-audited contract. It guards documentation-only invariants; no backend source, provider account, database, secret, bucket, DNS record, or real data was created.
- [ ] GAP-033 / P0 remains a hard stop, now precisely enumerated in v3.0/v1.1: owner evidence for production-domain/recovery, IPA/recipient/QR/reconciliation, Paymob onboarding and callback/inquiry details, policies, Access session/offboarding, Turnstile/abuse controls, proof-risk decision, and account/backup/billing/RPO-RTO ownership; then a separate explicit authorization to begin P1.

## Session 41 (2026-11-29) — execution-phase re-audit and reusable planning playbook

- [x] Re-audited the v3.0/v1.1 backend plan against project working rules, Chunking and Reuse mechanisms, current runtime/static seams, Pages boundary, contract, tests, permanent records, and open PR state. Found the previous build order correct but too compressed for a clean-context implementer to execute without rediscovering phase rereads/manual gates.
- [x] Promoted the checklist to v3.1. It is now a self-contained P0 + P1–P9 execution guide: exact project reference manifest; shared before/during/after phase rhythm; component-sized dependency map; and entry/reread/app-business-security-rule/build-only/must-not-build/automated/manual/exit records for every phase.
- [x] Added `archive-extras/documentation/PLAN_CREATION_PLAYBOOK.md` v1.0. It generalizes the requested multi-pass, chunk-by-chunk plan method for any project/agent, including weak-agent stops, source research, contracts, right-sized phases, mutation proof, cross-document re-audit, operations, and final handoff.
- [x] Regression evidence: focused `backend-plan.test.js` passed 6/6; deliberately removing P8’s required applicable-rules label, P7’s manual-proof label, and the playbook’s no-fixed-audit rule each produced the expected focused failure before exact restoration; central `verify_project.py` then passed all 45 Node tests plus inventory/syntax/structure checks.
- [ ] P0 remains the only next backend action gate. v3.1 changes planning clarity, not business readiness: no backend source/account/provider/database/DNS/secret/storage/real data has been created, and owner evidence plus separate authorization are still required.
