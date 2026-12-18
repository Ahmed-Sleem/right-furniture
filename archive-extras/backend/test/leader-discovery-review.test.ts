/** Leader regressions for hidden C components; synthetic data only, no active storefront mount. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { mountCollectionsBrowser, mountCollectionView, mountCollectionsMenu, mountRecommendationList, recommendProducts } from "../src/parallel/agent-c-discovery/index.js";
import { syntheticSnapshot } from "./parallel-agent-c/fixtures.js";

function fixture() { const dom = new JSDOM('<button id=outside>Outside</button><div id=root><p>Existing content</p></div>', { url: "https://synthetic.test/shop", pretendToBeVisual: true }); return { dom, document: dom.window.document, root: dom.window.document.getElementById("root")! }; }

test("leader collection links use immutable document-origin URLs, not mutable baseURI authority", () => {
  const f = fixture(); try {
    const base = f.document.createElement("base"); base.href = "https://evil.test/"; f.document.head.append(base);
    assert.throws(() => mountCollectionsMenu(f.document, f.root, syntheticSnapshot(), { linkForCollection: () => "https://evil.test/collection" }));
    const menu = mountCollectionsMenu(f.document, f.root, syntheticSnapshot(), { linkForCollection: () => "/collections/living-edit" });
    const link = f.root.querySelector<HTMLAnchorElement>("a")!;
    assert.equal(link.href, "https://synthetic.test/collections/living-edit");
    base.href = "https://other-evil.test/"; assert.equal(link.href, "https://synthetic.test/collections/living-edit"); menu.dispose();
  } finally { f.dom.window.close(); }
});

test("leader stale recommendation actions cannot revive after update or disposal even if reattached", () => {
  const f = fixture(); try {
    let calls = 0; const snapshot = syntheticSnapshot(); const result = recommendProducts(snapshot, {});
    const view = mountRecommendationList(f.document, f.root, snapshot, result, { onOpenProduct: () => { calls++; } });
    const old = f.root.querySelector<HTMLButtonElement>("button")!;
    view.update(snapshot, result); f.root.append(old); old.click(); assert.equal(calls, 0);
    const current = f.root.querySelector<HTMLButtonElement>("button")!; current.click(); assert.equal(calls, 1);
    view.dispose(); f.root.append(current); current.click(); assert.equal(calls, 1);
  } finally { f.dom.window.close(); }
});

test("leader stale collection links and product actions are retired by redraw and dispose", () => {
  const f = fixture(); try {
    let calls = 0; const snapshot = syntheticSnapshot();
    const menu = mountCollectionsMenu(f.document, f.root, snapshot, { onOpenCollection: () => { calls++; } });
    const oldLink = f.root.querySelector<HTMLAnchorElement>("a")!;
    menu.update(snapshot); f.root.append(oldLink); oldLink.click(); assert.equal(calls, 0);
    menu.dispose(); f.root.append(oldLink); oldLink.click(); assert.equal(calls, 0); oldLink.remove();
    const view = mountCollectionView(f.document, f.root, snapshot, { onOpenProduct: () => { calls++; } }); view.showCollection("living-edit");
    const product = f.root.querySelector<HTMLButtonElement>(".agent-c-action")!;
    view.showCollectionList(); f.root.append(product); product.click(); assert.equal(calls, 0);
    view.dispose(); f.root.append(product); product.click(); assert.equal(calls, 0);
  } finally { f.dom.window.close(); }
});

test("leader every discovery root has one owner and failed mounts do not steal it", () => {
  const f = fixture(); try {
    const snapshot = syntheticSnapshot(); const result = recommendProducts(snapshot, {});
    const menu = mountCollectionsMenu(f.document, f.root, snapshot); const before = f.root.innerHTML;
    for (const mount of [() => mountCollectionView(f.document, f.root, snapshot), () => mountCollectionsBrowser(f.document, f.root, snapshot), () => mountRecommendationList(f.document, f.root, snapshot, result)]) assert.throws(mount, /owned/u);
    assert.equal(f.root.innerHTML, before); menu.dispose();
    const view = mountCollectionView(f.document, f.root, snapshot); menu.dispose(); assert.ok(f.root.querySelector("h2")); view.dispose();
  } finally { f.dom.window.close(); }
});

test("leader composite initialization fails without replacing existing content or leaking ownership", () => {
  const f = fixture(); try {
    const before = f.root.outerHTML;
    assert.throws(() => mountCollectionsBrowser(f.document, f.root, { products: [], collections: [null] }));
    assert.equal(f.root.outerHTML, before);
    let browser!: ReturnType<typeof mountCollectionsBrowser>;
    assert.doesNotThrow(() => { browser = mountCollectionsBrowser(f.document, f.root, syntheticSnapshot()); }); browser.dispose();
    const replacement = mountCollectionsMenu(f.document, f.root, syntheticSnapshot()); const replacementHtml = f.root.outerHTML;
    browser.dispose(); assert.equal(f.root.outerHTML, replacementHtml); replacement.dispose();
  } finally { f.dom.window.close(); }
});

test("leader collection updates remain atomic when a route adapter rejects the next list", () => {
  const f = fixture(); try {
    let reject = false; let opens = 0; const snapshot = syntheticSnapshot();
    const view = mountCollectionView(f.document, f.root, snapshot, { linkForCollection: () => reject ? "javascript:bad" : "#safe", onOpenCollection: () => { opens++; } });
    const before = f.root.outerHTML; reject = true; assert.throws(() => view.update(snapshot, "ar"));
    assert.equal(f.root.outerHTML, before);
    reject = false; f.root.querySelector<HTMLAnchorElement>("a")!.click(); assert.equal(opens, 1); view.dispose();
  } finally { f.dom.window.close(); }
});

test("leader recommendation presentation rejects forged rankings reasons and excluded products", () => {
  const f = fixture(); try {
    const snapshot = syntheticSnapshot(); const result = recommendProducts(snapshot, { productId: "alpha-sofa" });
    const mount = (value: unknown) => mountRecommendationList(f.document, f.root, snapshot, value);
    assert.throws(() => mount({ ...result, items: result.items.map((item, i) => i === 0 ? { ...item, score: item.score + 1 } : item) }));
    assert.throws(() => mount({ ...result, items: result.items.map((item, i) => i === 0 ? { ...item, reasonCodes: ["same-category"] } : item) }));
    const first = { ...result.items[0]!, productId: "alpha-sofa", availability: "available" };
    assert.throws(() => mount({ ...result, items: [first] }));
    const neutral = recommendProducts(snapshot, {}); assert.throws(() => mount({ ...neutral, items: [...neutral.items].reverse() }));
  } finally { f.dom.window.close(); }
});

test("leader disclosure closes on focus leaving without stealing focus back", () => {
  const f = fixture(); try {
    const menu = mountCollectionsMenu(f.document, f.root, syntheticSnapshot()); menu.open();
    let focusSteals = 0; f.root.querySelector("button")!.addEventListener("focus", () => { focusSteals++; });
    const outside = f.document.getElementById("outside")!; outside.focus();
    assert.equal(focusSteals, 0);
    assert.equal(f.root.querySelector<HTMLElement>("nav")!.hidden, true); assert.equal(f.document.activeElement, outside); menu.dispose();
  } finally { f.dom.window.close(); }
});

test("leader disposed-by-callback views do not revive or throw from their own continuation", () => {
  const f = fixture(); try {
    const errors: unknown[] = []; f.dom.window.addEventListener("error", (event) => { errors.push(event.error); event.preventDefault(); });
    let view: ReturnType<typeof mountCollectionView>;
    view = mountCollectionView(f.document, f.root, syntheticSnapshot(), { onOpenCollection: () => view.dispose() });
    f.root.querySelector<HTMLAnchorElement>("a")!.click(); assert.deepEqual(errors, []); assert.equal(f.root.childElementCount, 0);
    view = mountCollectionView(f.document, f.root, syntheticSnapshot(), { onBack: () => view.dispose() }); view.showCollection("living-edit");
    f.root.querySelector<HTMLButtonElement>(".agent-c-back")!.click(); assert.deepEqual(errors, []); assert.equal(f.root.childElementCount, 0);
  } finally { f.dom.window.close(); }
});

test("leader composite updates are all-or-nothing and previous controls remain usable on rejection", () => {
  const f = fixture(); try {
    let reject = false; const snapshot = syntheticSnapshot();
    const browser = mountCollectionsBrowser(f.document, f.root, snapshot, { linkForCollection: () => reject ? "javascript:bad" : "#safe" });
    browser.showCollection("living-edit"); const before = f.root.outerHTML;
    reject = true; assert.throws(() => browser.update(snapshot, "ar")); assert.equal(f.root.outerHTML, before);
    reject = false; f.root.querySelector<HTMLButtonElement>(".agent-c-back")!.click(); assert.ok(f.root.querySelector(".agent-c-collection-list-view")); browser.dispose();
  } finally { f.dom.window.close(); }
});

test("leader oversized arrays fail before traversing caller-owned entries", () => {
  const f = fixture(); try {
    let reads = 0;
    const products = new Proxy(new Array(1000).fill(null), { getOwnPropertyDescriptor(target, key) { reads++; return Reflect.getOwnPropertyDescriptor(target, key); } });
    assert.throws(() => recommendProducts({ products, collections: [] }, {}));
    assert.ok(reads <= 128, `unbounded entry traversal: ${reads}`);
  } finally { f.dom.window.close(); }
});

test("leader oversized renderer projections are rejected before entry traversal", () => {
  const f = fixture(); try {
    let reads = 0; const snapshot = syntheticSnapshot(); const result = recommendProducts(snapshot, {});
    const items = new Proxy(new Array(1000).fill(result.items[0]), { getOwnPropertyDescriptor(target, key) { reads++; return Reflect.getOwnPropertyDescriptor(target, key); } });
    assert.throws(() => mountRecommendationList(f.document, f.root, snapshot, { ...result, items }));
    assert.ok(reads <= 128, `unbounded renderer traversal: ${reads}`);
  } finally { f.dom.window.close(); }
});

test("leader a rejected back-to-list draw retains its selected detail for a later update", () => {
  const f = fixture(); try {
    let reject = false; const snapshot = syntheticSnapshot();
    const view = mountCollectionView(f.document, f.root, snapshot, { linkForCollection: () => reject ? "javascript:bad" : "#safe" });
    view.showCollection("living-edit"); const before = f.root.outerHTML;
    reject = true; assert.throws(() => view.showCollectionList()); assert.equal(f.root.outerHTML, before);
    reject = false; view.update(snapshot, "ar"); assert.equal(f.root.querySelector("section")!.dataset.collectionId, "living-edit"); view.dispose();
  } finally { f.dom.window.close(); }
});
