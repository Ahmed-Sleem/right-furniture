# Next Sessions Roadmap

## After Task 1 (2026-11-28)
- [ ] Await Ahmed's next task. The download package is complete and verified; do not re-download unless the live site changes.
- [ ] If a rebuild/clone is requested: start from 07_design/design-tokens.css (single source of truth) + 06_products_data/products.csv + 04_images/products/ per AGENT_RULES §0.3 and the Reuse Mechanism (search for existing Dawn-based starters first).
- [ ] If GitHub push is requested: init git repo, follow github_repos_rules.md (Ahmed-Sleem identity, PAT via temp variable only, verify + secret scan before push).
- [x] Task 2 done (2026-11-28): all 35 items verified present vs live; 193 snapshot-lost files restored. See IMPLEMENTATION_LOG.
- [ ] Before next task: re-run `python3 right-furniture-download/scripts/verify_inventory.py` first — images may have truncated again (GAP-005). If FAIL, run `restore_missing.py` + favicon fetch + `extract_text.py` + `build_inventory.py`.
- [x] Task 3 done (2026-11-28): repo Ahmed-Sleem/right-furniture created & pushed (e35954a). GAP-005 resolved. See IMPLEMENTATION_LOG.
- [ ] Next: await Ahmed's task. If Pages/live site wanted, enable GitHub Pages for storefront/dashboard (needs decision: which file is index?).
- [ ] Task 4 publication pending: local commit `57e49ee` is validated; use a fresh authorized GitHub credential (do not reuse the previously exposed PAT), push to `main`, enable Pages source as GitHub Actions, watch the workflow, and smoke-test the live URL. Backend remains intentionally unstarted.
- [x] Task 4 local scope complete (2026-11-28): full download moved under `archive/`; new storefront is `index.html`; search behavior unified; footer matches subscribe panel; attached backend checklist read/copied unchanged. See latest implementation log. Publication is tracked as GAP-006.
- [ ] Task 6 remaining: commit and push the validated hero-slider exit-animation refinement directly to `main`, then verify the Pages workflow and live HTML hash. The current live page is still the prior published version. Do not reuse the previously exposed PAT.
