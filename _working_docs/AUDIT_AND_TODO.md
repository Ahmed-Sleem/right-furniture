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
