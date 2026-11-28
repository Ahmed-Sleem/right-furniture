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
