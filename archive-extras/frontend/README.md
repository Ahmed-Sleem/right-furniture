# Public asset sources and font provenance

L6 chunk6 is a static asset extraction, **not checkout activation**. `runtime/` alone is deployable; no source directory or npm install is needed by Pages. Existing palette, fallback stacks and cascade are unchanged. The four storefront bodies and bridge are byte-exact; the dashboard drops only two trailing closing-tag indentation spaces, recorded explicitly in the extraction baseline for clean whitespace checks. `extraction.json` records their original commit, page, UTF-8 byte count and SHA-256 (81,167 storefront CSS bytes, not the earlier 81,163 character count). The dashboard and cart redirect bridge retain their existing designs and purpose.

## Ownership and offline builds

- `styles/*.css`: canonical editable public CSS. Reuse existing tokens/components; do not edit generated copies or introduce a parallel theme. An intentional future style change must update the extraction baseline guard explicitly, not silently claim original-byte identity.
- `public-styles.json`: one style-key/ID/page-cascade registry. Existing style IDs are now on their link elements.
- `fonts.json`: pinned source/package/license provenance and exact unmodified WOFF2 filenames, sizes, SHA-256, faces and Unicode ranges. These source records are not runtime downloads.
- `../development/scripts/build_public_styles.py`: deterministic standard-library-only builder/checker. `fonts` CSS comes directly from the face manifest (not another editable font stylesheet); all other CSS is emitted as exact source bytes.
- `../../runtime/assets/styles/<key>.<full-sha256>.css`: generated checked-in deployment files. Font URLs are relative `../fonts/…`, so Pages project subpaths work. Source CSS may not import other CSS, define fonts or reference URLs; add new dependency rules centrally before expanding that policy.
- `../../runtime/assets/fonts/`: six pinned WOFF2 files and two upstream OFL1.1 licenses. No unused/stale style/font assets are allowed.

From repository root:

```sh
python3 archive-extras/development/scripts/build_public_styles.py
python3 archive-extras/development/scripts/build_public_styles.py --check
node --test archive-extras/development/tests/public-styles.test.js
npm run test:public-browser --prefix archive-extras/backend
python3 archive-extras/development/scripts/verify_project.py
```

Build rewrites registered stylesheet/script links and owned emitted CSS/JS, removing stale outputs. It does not fetch network resources, regenerate fonts, minify sources, change application logic, add security headers or enable an API. Check validates source/output, hashes, links/order/IDs, real HTML structure, face/license bytes, pinning and stale files before existing semantic tests. Central verification runs it before the single test-only `tests/support/public-document.js` projection, and includes the public Chromium smoke after backend verification. The helper expands validated **real linked bytes** to keep every pre-existing CSS/HTML/script assertion; raw document tests separately reject inline style elements/external font styles. No production HTML is transformed into inline CSS by that helper.

## Font import record

Downloaded via npm registry and SHA512 package-integrity checked before copying, using:

- `@fontsource-variable/inter@5.3.2`, `https://registry.npmjs.org/@fontsource-variable/inter/-/inter-5.3.2.tgz`; use the Latin/Latin-ext `wght` normal files, expose the already-requested `Inter` family at weights400–800. Copyright2016 Inter Project Authors; `LICENSE-inter.txt`.
- `@fontsource/cormorant-garamond@5.3.1`, `https://registry.npmjs.org/@fontsource/cormorant-garamond/-/cormorant-garamond-5.3.1.tgz`; Latin/Latin-ext normal400 and italic400. Copyright2015 Cormorant Project Authors; `LICENSE-cormorant.txt`.

Full package integrities and individual binary/license hashes are in `fonts.json`. Reimport/update intentionally: fetch exact pinned artifacts, verify the recorded tarball SHA512, compare upstream file SHA256 and licenses, copy unmodified files to digest names, review face/coverage/weight metadata and rerun all checks/browser probes. Do not commit tarballs or add frontend npm dependencies. Current files reproduce offline from checked-in assets; the ordinary build never needs registry access. CSS family alias does not edit font binaries. No claim that these are byte-identical to Google's former browser-dependent responses.

All faces use `font-display:swap`, system fallbacks remain intact, no speculative preload. Latin/Latin-ext matches current English public copy; unsupported scripts (including Arabic search input) use native fallbacks, not a new coverage promise. Existing public CSS actually selects Inter; formerly requested Cormorant remains available but is not newly applied or automatically fetched. The smoke explicitly loads all six faces with Latin/extended characters to prove decoding, separately from ordinary page requests.

## Chunk6 evidence limits and then-next work (historical; chunk7 supersedes below)

Real Chromium158 exercises a static `/store/` subpath at1280/390px and blocked-font390px: five local storefront sheets, normal Inter initial load, six explicitly decoded faces, fallback readability/no horizontal overflow, actual product/add/cart/policy/native-dialog focus/navigation clicks, no external request or API activation. It separately inspects dashboard CSS/font and the JS-disabled redirect-bridge fallback. Test-only response policy `style-src-elem 'self'; font-src 'self'` allows real sheets/fonts, blocks injected inline-style and external-font probes; **not deployed/full CSP**. Inline application scripts, handlers and style attributes remain and must be migrated before strict script/full CSP. No unsafe-inline script exception was added. Screenshots/temporary probe logs stay outside Git; this is not a full customer checkout, physical-device/AT/native-picker/bfcache/provider acceptance.

Next: executable script/handler/style-attribute extraction, full CSP, official provider-script bootstrap/config, storefront lifecycle mount and current-cart revision/CAS exact purchased-quantity reconciliation, then complete synthetic customer COD/InstaPay browser journeys. Unknown intents never unlock a replacement order; new cart additions must survive late accepted receipts. All22 owner checks remain pending in the single owner checklist; Paymob last. Final obsolete product-copy cleanup/measured efficiency then full-project audit plan/map/part-by-part audit follow implementation.

## L6 chunk7 — external classic scripts (current)

The existing offline command now also owns `scripts/{storefront,bridge}.js`, `public-scripts.json` and `runtime/assets/scripts/<key>.<full-sha256>.js`. **not checkout activation**: this is byte-exact extraction from80725de, not an application rewrite. Storefront85,621bytes, bridge57bytes; original-byte/commit guards remain explicit. Edit canonical source then run the same build/check; do not edit generated copies. `public-scripts.json` owns page order, baseline counts/hashes and seven unchanged dependencies: six parser-loaded classic catalogue dependencies plus the lazy Three vendor. Parser-blocking classic scripts remain in their original positions; no module/defer/async added, no bundler/minification, no global or URL rebasing. The shared emitted-file loop removes stale CSS/JS. Build rewrites registered CSS and script slots only; it does not fetch network resources, bootstrap a provider, install headers or enable checkout.

Raw HTMLParser/order/attribute/hash/dependency/stale guards run before the one shared test-only real-linked-CSS/script projection. All old semantic and no-API/no-mount checks still inspect real deployed script bytes, not an empty HTML shell. `node --test archive-extras/development/tests/public-scripts.test.js` includes deterministic byte/order checks and isolated real-builder negative fixtures. A subsequent intentional logic change must deliberately revise the extraction identity guard, rather than pretend to preserve the original bytes.

The real static Chromium smoke adds actual search, classic globals/inline handlers, seven initial local scripts, explicit lazy3D fetch, query-preserving bridge redirect and Back navigation. Test-only `script-src-elem 'self'; style-src-elem 'self'; font-src 'self'` permits those loads and rejects injected inline and foreign scripts plus previous style/font probes. **not deployed/full CSP**: handler and style attributes remain unchanged, including generated handlers/styles. There is no unsafe-inline script exception. No header, API/default/provider/SQL/dependency change, checkout remains disabled. Browser early-load navigation may automatically replace history even for assign; byte-exact source and existing VM semantics prove location.replace, not the Back assertion alone.

Measured index HTML113413→27920raw, gzip35984→8495; extracted script85621raw/27614gzip. Separate cold HTML+script gzip36109 vs35984 before (CSS/fonts unchanged), not a proven speedup. Bridge911→974raw/534→566gzip plus57raw/71gzip script; two extra requests. Cache gains/CloudflareCPU/heap/device latency were not measured; no speculative efficiency claim. Follow-up remains handler/style-attribute extraction/full CSP, official provider bootstrap/config, route lifecycle mounting/current-cart revision/CAS purchased-quantity reconciliation and full synthetic customer COD/InstaPay browser flow. All22 owner checks pending, Paymob last; no full L6 completion/deployment. Final obsolete product-copy cleanup/measured efficiency then full-project audit plan/map/part-by-part audit remain after implementation.
