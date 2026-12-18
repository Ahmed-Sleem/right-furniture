> Leader correction (2026-11-29): this is preserved worker evidence/draft, not the final acceptance or current publication state. Actual published C head `029fd02cadf34ea680100690deb643e898dc3d38` was subsequently retrieved and corrected on the leader. Read [leader acceptance](../leader-integration/AGENT_C_ACCEPTANCE.md) for defects, final tests/faults/two reviews and limits. C remains hidden/unmounted. Historical dates and original worker results below are not the leader review date/proof; wiring proposals require separate leader review and runtime gates.

# Agent C storefront integration guide — leader only

Status: **future, authorized integration only; not performed**. The Agent C libraries and components are unmounted in this change. No route, mount node, real catalogue record, cart writer, database binding, deployment, or launch approval is created here.

## 1. Required gate order

The leader must preserve the existing order; this document does not authorize skipping it:

1. Complete the current runtime, database, authentication, and owner gates.
2. Obtain the required independent review.
3. Integrate the hidden components with synthetic/approved test data and run owner tests and fixes.
4. Only after those owner steps, request the explicitly authorized formal audit.
5. Populate real final products only after that audit and owner approval.
6. Run delta and full regression, then obtain separate launch approval.

Do not deploy, provision, migrate, write secrets, send provider messages, or perform customer/provider transactions as part of this integration guide.

## 2. Ownership boundary and the required adapter

Existing owners remain authoritative:

| Concern | Existing owner | Leader-owned Agent C adapter must do |
| --- | --- | --- |
| Display catalogue, variants, tags, models | `runtime/assets/product-catalog.js`, `product-details.js`, `product-tags.json`, `models/catalog.js` | Produce a narrow `CatalogueSnapshot`; do not create a second product/price/stock authority. |
| Server catalogue, price, variant, cart, order validation | `backend/src/workflows/{l3-catalog,p5-catalog,p5-validation}.ts` | Reuse its approved projection when real data is authorized; never trust Agent C for purchase facts. |
| Persistent cart | `backend/src/checkout/{storefront,cart,persistent-cart}.ts` and the classic cart application | Supply only read-only `{productId, variantId}` context lines. Agent C must not read storage or mutate cart state. |
| Routing and collection filtering | `archive-extras/frontend/scripts/storefront.js` | Supply same-origin collection links and open/back callbacks; Agent C does not own the router. |
| Product details | the classic storefront's existing `openP` flow | Map a stable product ID to the existing product index and call the existing detail flow with the source element. |
| Language and direction | the storefront's selected locale | Pass `en` or `ar`; the components set `lang` and `dir` on their rendered regions. |

**Classic-scope warning:** `ITEMS`, `IX`, `openP`, and the current cart/filter state are in the classic storefront's lexical scope. A separately loaded Agent C IIFE cannot safely reach into those private bindings. Add a narrow adapter inside that owner scope and pass it explicitly to the Agent C entry point. Do not expose the whole catalogue, cart, storage, or private application state globally.

The future leader-owned adapter contract is:

```ts
interface LeaderDiscoveryAdapter {
  getSnapshot(): CatalogueSnapshot;
  getContext(): RecommendationContextInput;
  getLanguage(): Language;
  openProduct(productId: string, source: HTMLElement): void;
  openCollection(collectionId: string, source: HTMLElement): void;
  backToCollections(collectionId: string, source: HTMLElement): void;
}
```

`getSnapshot()` must return owner-approved display data, and the entry point must call `validateCatalogueSnapshot` before mounting. `getContext()` may return an empty context; invalid context must be left to the library's honest fallback rather than filled with invented facts.

## 3. Browser entry and bundle

The following are **proposed leader-owned future paths, not files created by Agent C**:

- `archive-extras/backend/src/browser/agent-c-entry.ts`
- `archive-extras/backend/scripts/build-agent-c.ts`

The entry point should import only the explicit browser-safe barrel:

```ts
import {
  createRecommendationSession,
  mountRecommendationList,
  mountCollectionsBrowser,
  validateCatalogueSnapshot,
} from "../parallel/agent-c-discovery/index.js";
```

It must export an explicit initialization function, not mount at module evaluation. Initialization receives the leader adapter and the two owned mount elements. It should:

- validate and retain one snapshot for the session;
- create one `RecommendationSession` for the current anonymous page context;
- mount the recommendation list and optional Collections browser only when the leader explicitly enables them;
- update context/snapshot/language through the existing owner notifications;
- call `reset()`/`dispose()` and component `dispose()` on route teardown/pagehide;
- never install a storage, network, cart-write, or route listener of its own.

Build the entry as a self-contained browser IIFE with the same reviewed esbuild model as the existing public checkout build: `bundle: true`, `platform: "browser"`, `format: "iife"`, `target: "es2022"`, `write: false`, and a measured byte budget. Do not use the checkout entry itself, do not add a server import, and do not emit a module script into the classic pipeline.

## 4. Classic public script and style registration

The current public pipeline intentionally allows only two classic scripts and seven style keys. Adding Agent C therefore requires deliberate leader-owned registry/build changes; dropping a file into `runtime/` is not sufficient.

### Scripts

1. Have `build-agent-c.ts` write the reviewed IIFE to the ignored build output `archive-extras/backend/dist/agent-c/agent-c.js`, plus its byte/hash metadata. The TypeScript entry remains the source of truth; generated output is not committed or hand-edited.
2. Update `archive-extras/frontend/public-scripts.json` with an `agent-c` script key and its `index.html` position after the existing storefront adapter. Preserve the existing key order as `storefront`, `bridge`, `agent-c`, and put `agent-c` after `storefront` in the `index.html` page order. Update the baseline/provenance fields only through the normal reviewed provenance process.
3. Update `archive-extras/development/scripts/build_public_styles.py` so its explicit script-key list, page-order, and emitted-file assertions support the third script. Keep the existing canonical `storefront.js`/`bridge.js` source assertion intact, and read `agent-c` from `backend/dist/agent-c/agent-c.js` as a reviewed prebuilt input rather than adding generated source to Git. Do not bypass assertions or edit hashed runtime output by hand.
4. During authorized integration, run:

   ```sh
   npx tsx archive-extras/backend/scripts/build-agent-c.ts
   python3 archive-extras/development/scripts/build_public_styles.py
   python3 archive-extras/development/scripts/build_public_styles.py --check
   ```

   The generated file should be `runtime/assets/scripts/agent-c.<full-sha256>.js`; `runtime/index.html` must reference that exact hash and remain an external, parser-loaded script with no inline body, `async`, `defer`, or `type="module"` change.

### Styles

1. Promote the scoped presentation asset to the canonical frontend style location as `archive-extras/frontend/styles/agent-c-discovery.css`, byte-comparing it with `backend/src/parallel/agent-c-discovery/assets/agent-c-discovery.css`. This is a presentation asset promotion, not a new theme or catalogue authority.
2. Add an `agent-c-discovery` key/id to `archive-extras/frontend/public-styles.json` and add it to the `index.html` cascade in a reviewed order.
3. Update the builder's explicit style-key, canonical-source, page-order, and emitted-file assertions for the new key.
4. Run the same offline build/check commands above. Do not add inline style attributes, `@import`, `url(...)`, external fonts, or a new color token authority.

The current CSP candidate already uses same-origin `script-src 'self'` and `style-src 'self'`; the reviewed bundle and stylesheet must remain same-origin. Do not add `unsafe-inline` or a new network origin to make the components work.

## 5. Mount and navigation callbacks

At authorized integration time only, add empty, initially hidden mount elements with stable leader-owned IDs such as `agent-c-recommendations-mount` and `agent-c-collections-mount`. Keep them hidden until the separate exposure decision. No real product or collection records belong in this HTML change.

Wire callbacks as follows:

- `onOpenProduct(productId, source)`: resolve the ID through the existing owner projection and invoke the existing `openP` detail flow with the source element. Do not add to cart or buy now.
- `onOpenCollection(collectionId, source)`: invoke the existing collection route/filter adapter. If no route exists, use the component's detail callback and treat `#agent-c-collection-<id>` only as a candidate deep link, not as evidence of a working route.
- `linkForCollection(collectionId)`: return a bounded same-origin HTTP(S) URL. The library rejects credentials, script URLs, and unrelated origins.
- `onBack(collectionId, source)`: restore the previous list/route without creating a second router. Preserve the component's focus restoration; avoid a second competing focus/navigation transaction.
- On startup and route changes, use `collectionIdFromHash` only if the leader has implemented the corresponding deep-link route. Dispose old listeners before mounting a replacement.

For cart context, use the existing cart owner's read-only handoff and map each line to `{productId, variantId}` only. Quantities, prices, contact details, order data, and storage keys are not Agent C inputs. If that handoff is unavailable, use an empty cart and the labelled neutral fallback.

## 6. One-Worker public package

After the classic runtime source and registries are reviewed, run the normal backend build:

```sh
npm run build --prefix archive-extras/backend
```

`build-worker.ts` copies the reviewed `runtime/assets` tree and `runtime/index.html` into the one-Worker public package. Confirm that the new hashed Agent C script and stylesheet are present in `dist/worker-package/public`, that the document references the same hashes, and that no private workflow/source files enter `public`. The Worker dry-run is not a deployment.

Then run the focused Agent C tests, TypeScript check, relevant native browser/CSP tests, central verification, and audit. Real-browser keyboard, focus, RTL/LTR, deep-link/back, unavailable-member, and no-network/no-storage acceptance remains required; JSDOM alone is not that proof.

## 7. Integration acceptance record

The leader should record, separately from this handoff:

- exact adapter source and snapshot provenance;
- registry/build diff and generated asset hashes;
- synthetic and approved-data validation results;
- native browser/CSP/accessibility results, including real devices or explicit limitations;
- independent review and owner-test disposition;
- formal audit authorization before real final products;
- delta/full regression and separate launch decision.

Nothing in this guide has been executed against the storefront.
