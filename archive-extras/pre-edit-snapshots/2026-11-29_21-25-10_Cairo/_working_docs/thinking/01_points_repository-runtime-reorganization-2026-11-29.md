# DELETE AFTER: The repository-runtime reorganization, supplied cutout replacement, intro-control alignment, footer-gap repair, validation, push, PR merge, deployment, and final user comparison are complete.

# Repository/runtime reorganization + supplied images checklist

- [ ] Re-read all project governance, audit, implementation, changelog, roadmap, Git state/branches, deployment workflow, current asset contracts, GUI source/tests, and supplied image archive before edits.
- [ ] Inspect the uploaded `no background.zip.txt` without trusting its extension; verify archive integrity, enumerate every item, reject unsafe/duplicate/metadata entries, decode every candidate image, and map each image to an existing product only from evidence.
- [ ] Resolve the important deployment-layout ambiguity: define the two requested top-level areas, their exact contents, the runtime entrypoint, and the Pages/VPS behavior without breaking the current site or silently discarding quality/test/docs sources.
- [ ] Create a Cairo-timestamped SHA-256 pre-edit archive covering every affected current source, workflow, asset, test, manifest, and documentation file before structural or GUI changes.
- [ ] Create a minimal runtime-only deployment directory with exactly the files needed to serve the storefront on static hosting/VPS; place source history, original downloaded material, version snapshots, tests, scripts, governance/docs, and other extras in the archive/extras area or otherwise safely excluded from deploy output.
- [ ] Update Pages/static-server deployment paths and all relative URLs/contracts so the site runs from the intended runtime root; preserve checkout bridge, dashboard, search, cart, PDP/3D/AR, source maps/manifests, and no broken links.
- [ ] Rename the supplied images cleanly, replace only the current corresponding product-cutout assets after mapping/validation, preserve original provenance/hash records, and update all manifest/verifier/test expectations atomically.
- [ ] Audit the full GUI and repair the visible empty space below the footer without masking other layout/overflow defects; verify responsive, checkout, overlay, and normal page scroll behaviors remain correct.
- [ ] Center the intro slideshow counter and arrow controls as requested while retaining accessible controls, touch/keyboard behavior, mobile responsive layout, and collision-safe information/card placement.
- [ ] Update centralized inventory/integrity checks and focused automated tests; intentionally break each new meaningful guard and observe the appropriate failure before restoration.
- [ ] Run focused/full test suites, syntax/integrity verification, static-server smoke tests, responsive JSDOM/browser checks where available, external link/path crawl, and a clean runtime-only deployment simulation.
- [ ] Update permanent audit/log/changelog/roadmap records, compare each completed line to the user’s request, then delete this checklist only after validation, push, merge, deployment, and final comparison.
