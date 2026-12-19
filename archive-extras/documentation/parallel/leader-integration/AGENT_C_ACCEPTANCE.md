# Leader acceptance — hidden recommendations and Collections

**Current owner clarification — Chunk65:** Collections are simply owner-supplied item groups (perhaps four, not a fixed count), attractively presented using the existing design language. No collection-management feature, inferred compatibility or mandatory coordination rationale. The [canonical discovery plan](../../PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN.md) supersedes any richer draft collection requirement below; reconcile hidden C schema/content and tests before exposure after runtime gates. Do not invent owner groups or request final catalogue content now.

Review date: 2026-11-29. **Hidden source acceptance only. Not integrated, owner-test ready, formally audited, deployed, or launch ready.** This record supersedes earlier C-unavailable status and the worker's acceptance/readiness claims where they differ. Worker documents have historical dates supplied by that handoff; those dates are not the review date.

## Provenance and independent baseline

- Leader baseline: `3ac0cc50eec103e60972d44b9813b58f6b2bc087` on `arena/08d0bcd0-right-furniture` (already published, exact CI `50215301505` successful).
- Immutable C head: `029fd02cadf34ea680100690deb643e898dc3d38`, branch `arena/9c90de51-right-furniture`, common base `4544bf0e2a715b0ffbffe3e2b5aa2e6f34a0fc54`.
- Fetched actual objects and inspected the diff/archive: **29 additions, no edits**. Guarded copying required exactly 29 original files and all targets absent. No merge, reset, other-branch write, or reconstruction from prose.
- Eleven source/assets files under `backend/src/parallel/agent-c-discovery/`; four tests/fixture files under `backend/test/parallel-agent-c*`; fourteen documents under `documentation/parallel/agent-c-discovery/`. The exact immutable Git tree is the original manifest authority.
- Original TypeScript check and **25/25 original tests independently passed on the current leader baseline before fixes**. Passing worker tests did not establish correctness; leader then reproduced defects below. Original worker 30-fault report is preserved as worker evidence, not claimed as 30 leader-reproduced faults.

## Findings and corrections

| ID | Independently observed problem | Corrected owner / evidence |
|---|---|---|
| C-L01 | `document.baseURI` allowed a changed base element to decide allowed origin; emitting relative URLs let later base changes redirect links. | `view-utils.ts`: resolve against document URL, enforce HTTP(S)/origin/credentials, emit absolute canonical URLs; adversarial base regression. Original link expectation updated for intentional absolute output. |
| C-L02 | `isConnected` alone allowed detached old controls to become live again after reattachment following redraw/dispose. Multiple mounts could overwrite the same root, and an old handle could then erase a newer component. | Shared WeakSet root ownership and staged render generations; shared buttons and collection links enforce current generation. Failed initial mounts release their claim. Idempotent disposal cannot erase the next owner. |
| C-L03 | Collection update changed language/state before link-adapter validation; composite mounted/replaced children before validating both. Rejection could leave partial content or leaked ownership. | Prepare detached children before replacement, cleanup failed children, commit only successful redraws; standalone state rollback. Back-to-list preserves selected detail when preparation fails. Tests retain usable previous controls and verify clean remount. |
| C-L04 | Renderer accepted shape-valid but forged scores, reasons, current/cart exclusions or ordering. | Reuse `recommendProducts` as ranking owner for the validated result context/prefix length; no second scoring implementation. Strict shape/availability/context checks remain. |
| C-L05 | Disclosure stayed open when keyboard focus left. Callback-driven disposal could be followed by its own stale continuation, throwing or reviving navigation. | Close on focusout without returning focus; generation/disposal fences on detail/back continuation. Composite keeps a stable menu-trigger opener for back. |
| C-L06 | Sparse-array validation traversed caller-owned oversized arrays before checking length. | Snapshot and renderer preflight common ceiling before entry traversal, then existing narrower field limits; proxy-count regressions. These bounds do not claim protection against malicious in-process getters/proxies executing arbitrary application code. |
| C-L07 | Initial native card check only measured internal card overflow and missed cards themselves growing beyond the viewport. | Strengthened check to viewport bounds/page width; reproduced long-name overflow. Scoped `overflow-wrap: anywhere` and minimum inline size fix it. Desktop English and 360px Arabic native checks now pass. |
| C-L08 | Language, availability and product-card implementations repeated rules/components inside C. | Shared language/render ownership helpers, one display-availability summary in validation, one existing C product card used by recommendations and Collections; shared `browser/dom.ts` action button reused. No shared production owner or A/B file was edited. |

## Research and reuse decisions

Read the actual discovery plan, current coordination/selected runtime gates, rules/current records/map, C contracts/source/styles/tests/guides and existing safe DOM/catalogue/cart/navigation/build owners. No whole-repository or historical full-file reading claim.

- W3C APG [disclosure navigation example](https://github.com/w3c/aria-practices/blob/main/content/patterns/disclosure/examples/disclosure-navigation.html), fetched through GitHub contents API: ordinary navigation links are not an ARIA menu widget; natural Tab, Escape/focus return and closing when focus leaves matter. Keep button disclosure plus links; test optional arrow/Home/End separately. No new UI dependency needed.
- W3C TAG [Privacy Principles: Data Minimization](https://github.com/w3ctag/privacy-principles/blob/main/index.html#data-minimization), fetched through GitHub contents API: restrict transferred data to user goals and minimize requested data. C stays instance-memory only with product/category/tag/cart-ID context, no identifiers, storage, history, contact/order/receipt data, analytics or provider call.
- Existing `browser/dom.ts` owns safe text/button/focus primitives. Existing catalogue/cart/server validation and classic storefront own business facts and navigation. C receives a validated projection; no stock/price/quote/order/physical-fit authority is added. Reuse the existing ranking implementation for renderer consistency, not a copied rule.
- Existing native HTTPS/Chromium fixture reused. New browser fixture uses a generated synthetic bundle only, current base design tokens plus scoped C CSS, strict external-script/style CSP, no connect permission and no unsafe browser flags. No package/lock/config/workflow/environment change.

## Tests, faults and two ordinary reviews

Existing test glob centrally includes **13 new leader DOM/validation regressions and 1 native Chromium test**, in addition to original 25 C tests: **39/39 focused pass**. Commands:

```sh
npm run check --prefix archive-extras/backend
archive-extras/backend/node_modules/.bin/tsx --test archive-extras/backend/test/leader-discovery-{review,browser}.test.ts archive-extras/backend/test/parallel-agent-c-{recommendations,collections,boundaries}.test.ts
python3 archive-extras/development/scripts/verify_project.py
node --test archive-extras/development/tests/{backend-plan,repository-layout,free-tier-feasibility}.test.js
```

Initial nine leader regressions all failed against original C; oversized traversal and the strengthened native viewport check were also observed red before correction. Final deliberate-fault run: **35/35 intended `ERR_ASSERTION` failures**, each in a disposable backend copy with existing locked dependencies linked. Each changed file restored byte-exact in `finally`; original workspace bytes compared unchanged. Final green suite rerun. Three initially unsuitable probes were corrected: leaked ownership had produced a generic exception rather than an assertion (added explicit remount `doesNotThrow`), final focus position masked a transient focus steal (counted focus events), and updating an already-atomic child did not simulate a partial composite commit (mutated early child disposal instead). No test was weakened to green.

| Fault IDs | Faults applied independently |
|---|---|
| 01–02 | Use mutable baseURI as authority; return relative uncanonicalized link. |
| 03–07 | Drop recommendation generation; force released owner active; drop menu generation; drop member generation; allow duplicate root owner. |
| 08–11 | Replace composite root before validation; leak failed mount claim; remove repeat-dispose guard; mutate collection root language before link validation. |
| 12–16 | Ignore canonical score; ignore reasons; ignore rank/exclusion/order comparison; skip focusout close; steal focus on leaving. |
| 17–22 | Continue forward/back after callback disposal; dispose composite child before validation; remove snapshot/renderer traversal preflight; reset selected state before back draw succeeds. |
| 23–31 | Native wrong RTL; broken End; missing Escape return; missing detail-heading focus; missing back-opener focus; unavailable action exposed; live detail callback removed; stale action revived; disposal fails to clear recommendations. |
| 32–35 | Synthetic bundle injects forbidden inline script (CSP assertion); probes storage (storage assertion); attempts external prefetch (CSP/external assertion); removes long-text wrapping (viewport assertion). Last three probe the browser harness, not production network/storage features. |

Native Chromium evidence: desktop 1280 English and narrow 360 Arabic, ordinary disclosure keyboard behavior/End/Escape/focus leave, detail/back focus, unavailable member has no action, current detail callback works, stale callback retired, long 240-character synthetic name stays within viewport, zero recorded unexpected external requests/storage reads/CSP violations/page errors, idempotent cleanup. This is component acceptance, **not actual phone, screen-reader, hosted CSP, integrated routes, or real catalogue acceptance**.

**Review 1 — invariant/security/lifecycle:** read actual normalized schema/context/rank/result and every mount/update/dispose path. Found origin confusion, generation/root ownership, ranking forgery, array preflight and callback continuation issues; added red regressions and bounded fixes. Rechecked unknown availability, excluded IDs, frozen session snapshots, neutral fallback, plain-text sinks and no purchase or tracking authority.

**Review 2 — reuse/integration/evidence:** reread final changed source against immutable C, composite detached preparation/failure cleanup/root reuse, focus/openers, browser fixture transport/CSP/network/storage assertions, CSS and final-population guide. Consolidated language/availability/card/action owners. Strengthened viewport assertion and fixed real overflow rather than accepting the first green. Repeated fault matrix against final source. Checked active entry/registry/bundle exclusion, A/B isolation, owner checklist hash, no dependency/config/schema/cloud changes, and truthful sequencing. These are two leader implementation reviews, **not an independent external reviewer or the explicitly gated formal audit**.

## Final combined proof

Final frozen-source central run `/tmp/rf54-central-frozen.log` exited **0**: **202 project tests + 584 backend tests**, TypeScript, build/Worker offline dry-run, dependency audit **0 vulnerabilities**, public browser **1/1**, checkout browser **11/11**, package browser **3/3**, and final project-contract/JavaScript parse checks PASS. Final focused C **39/39** and planning/layout/Free-feasibility **50/50** PASS. Existing B tests are included in the combined 584, not dropped. A source is still absent from this acceptance, not claimed tested.

Final fault rerun `/tmp/rf54-faults-frozen.log`: **35/35** assertion failures with exact restoration and unchanged real sources; final focused green rerun after faults. Frozen manifest covers all 17 C source/assets/test files. One earlier full run also passed; it is not substituted for this final frozen-source run. A pre-final run was intentionally stopped to remove whitespace findings before freezing the final source; no failing production guard was relaxed.

Credential-pattern scan and explicit **39-file scope** review passed: 32 additions (29 imported C files + 2 leader tests + this acceptance), 7 existing planning/record/map edits only. No A/B-owned source or active runtime/config/registry/dependency/schema files. Active runtime/registries/generated Worker bundle contain no C mount/import. Owner22 hash unchanged; staged diff whitespace check PASS. Current branch only; final exact remote/CI will be independently checked after push and before reporting (reproducible with `gh api "repos/Ahmed-Sleem/right-furniture/actions/runs?head_sha=$(git rev-parse HEAD)"`). No skipped read-only metadata job is hosted acceptance.

## Acceptance limits and next integration work

C source can be retained hidden on the leader; neither product gap is closed. A is still working and untouched; its handoff remains awaited. Reviewed B stays hidden. No import into active entry, route, public registry, storefront controller, admin shell, schema runner or hosted configuration. No real product population.

Leader order remains **A/B independent review → selected native D1/GitHub runtime and no-file history/full receipt actions/phone verification/cleanup/Free/restore gates → C catalogue/route/card/menu adapter and browser/physical-device acceptance → owner tests and notes/fixes → explicitly authorized formal audit → real final catalogue population → delta/full regressions → separately approved launch/domain**. Some bounded source preparation is complete, not that chain.

The 22 owner checks are unchanged (SHA256 `10106ce183bdc8a2081bbf48c76365ac51d2431ee86188fdd559ceb67dfb538a`). Cloudflare + GitHub, $0/no payment method, Repository secrets only, separate free public/staff origins, Telegram narrow notification/receipt exception, no customer Telegram/WhatsApp/email support, phone-only support, COD/manual InstaPay/Paymob future-only, one-year warranty and bed-specific-only assembly claims remain. No cloud/provision/migration/security/secrets/billing/real-provider/deploy/main merge/formal-audit/launch action. No new owner setup or product-content request now.
