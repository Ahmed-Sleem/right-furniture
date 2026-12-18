import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  AgentCValidationError,
  createRecommendationSession,
  normalizeTag,
  recommendProducts,
  validateCatalogueSnapshot,
} from "../src/parallel/agent-c-discovery/index.js";
import { mountRecommendationList } from "../src/parallel/agent-c-discovery/recommendation-view.js";
import { emptySnapshot, syntheticSnapshot, withAvailability } from "./parallel-agent-c/fixtures.js";

const ids = (result: ReturnType<typeof recommendProducts>) => result.items.map((item) => item.productId);

test("recommendations are deterministic, bounded, stable on ties, and do not mutate the snapshot", () => {
  const snapshot = syntheticSnapshot();
  const before = JSON.stringify(snapshot);
  const first = recommendProducts(snapshot, { categoryId: "seating" });
  const second = recommendProducts(snapshot, { categoryId: "seating" });
  assert.deepEqual(first, second);
  assert.equal(first.mode, "contextual");
  assert.deepEqual(ids(first), ["alpha-sofa", "beta-chair"]);
  assert.equal(first.items[0]!.score, first.items[1]!.score);
  assert.equal(JSON.stringify(snapshot), before);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.items));
  assert.throws(() => recommendProducts(snapshot, {}, { limit: 0 }), RangeError);
  assert.throws(() => recommendProducts(snapshot, {}, { limit: 13 }), RangeError);
  assert.throws(() => recommendProducts(snapshot, {}, { limit: null as never }), RangeError);
  assert.equal(recommendProducts(snapshot, {}, { limit: 2 }).items.length, 2);
});

test("current product, room, and cart context use supported relationships and exclude duplicates", () => {
  const snapshot = syntheticSnapshot();
  const current = recommendProducts(snapshot, { productId: "alpha-sofa" });
  assert.equal(current.mode, "contextual");
  assert.deepEqual(ids(current), ["beta-chair"]);
  assert.ok(current.items[0]!.reasonCodes.includes("shared-current-product-tag"));
  assert.ok(current.items[0]!.reasonCodes.includes("shared-current-product-collection"));
  assert.ok(!ids(current).includes("alpha-sofa"));
  const room = recommendProducts(snapshot, { roomTag: { en: "living room", ar: "غرفة معيشة" } });
  assert.deepEqual(ids(room), ["alpha-sofa", "beta-chair"]);
  assert.ok(room.items.every((item) => item.reasonCodes.includes("shared-room-tag")));
  const cart = recommendProducts(snapshot, { cart: [{ productId: "alpha-sofa", variantId: "standard" }] });
  assert.deepEqual(ids(cart), ["beta-chair"]);
  assert.ok(!ids(cart).includes("alpha-sofa"));
  assert.ok(cart.items[0]!.reasonCodes.includes("shared-cart-tag"));
  assert.ok(cart.items[0]!.reasonCodes.includes("shared-cart-collection"));
});

test("cold, sparse, invalid, and exhausted contexts have honest finite fallbacks", () => {
  const snapshot = syntheticSnapshot();
  const cold = recommendProducts(snapshot, {});
  assert.equal(cold.mode, "neutral");
  assert.deepEqual(ids(cold), ["alpha-sofa", "beta-chair", "delta-bed", "gamma-table"]);
  assert.ok(cold.items.every((item) => item.reasonCodes.includes("neutral-fallback")));
  const invalid = recommendProducts(snapshot, { productId: "not-in-catalogue" });
  assert.equal(invalid.mode, "neutral");
  assert.deepEqual(invalid.issues, ["unknown-product"]);
  assert.deepEqual(ids(invalid), ids(cold));
  const badCart = recommendProducts(snapshot, { cart: [{ productId: "alpha-sofa", variantId: "missing" }] });
  assert.deepEqual(badCart.issues, ["invalid-cart-line"]);
  const tooMany = recommendProducts(snapshot, { cart: Array.from({ length: 31 }, () => ({ productId: "alpha-sofa" })) });
  assert.deepEqual(tooMany.issues, ["cart-limit"]);
  const unavailable = recommendProducts(withAvailability(snapshot, "alpha-sofa", "unavailable"), { productId: "alpha-sofa" });
  assert.ok(!ids(unavailable).includes("alpha-sofa"));
  const exhausted = recommendProducts(withAvailability(snapshot, "beta-chair", "unavailable"), { cart: [
    { productId: "alpha-sofa" }, { productId: "beta-chair" }, { productId: "gamma-table" }, { productId: "delta-bed" },
  ] });
  assert.equal(exhausted.mode, "unavailable");
  assert.deepEqual(exhausted.items, []);
  assert.deepEqual(recommendProducts(emptySnapshot(), {}).mode, "unavailable");
});

test("session context is atomic, resettable, bounded, and disposable", () => {
  const session = createRecommendationSession(syntheticSnapshot());
  assert.deepEqual(session.replaceContext({ productId: "alpha-sofa" }), { ok: true });
  const before = session.getContext();
  const rejected = session.replaceContext({ productId: "unknown" });
  assert.equal(rejected.ok, false);
  assert.deepEqual(session.getContext(), before);
  assert.deepEqual(ids(session.recommend()), ["beta-chair"]);
  session.reset();
  assert.equal(session.recommend().mode, "neutral");
  session.dispose();
  session.dispose();
  assert.throws(() => session.recommend(), /disposed/);
  assert.deepEqual(session.replaceContext({}), { ok: false, issues: ["disposed"] });
});

test("snapshot validators reject duplicate, dangling, empty, unsafe, and unsupported collection data", () => {
  const snapshot = syntheticSnapshot();
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: [...snapshot.products, snapshot.products[0]!] }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, memberIds: [...collection.memberIds, "missing-product"] } : collection) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, memberIds: ["alpha-sofa", "alpha-sofa"] } : collection) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, memberIds: [] } : collection) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, basis: [{ kind: "shared-tag", tag: { en: "not-supported", ar: "غير مدعوم" } }] } : collection) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, collections: snapshot.collections.map((collection) => collection.id === "seating-edit" ? { ...collection, basis: [{ kind: "shared-category", categoryId: "dining", label: { en: "Dining", ar: "طعام" } }] } : collection) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: snapshot.products.map((product, index) => index === 0 ? { ...product, id: "UNSAFE ID" } : product) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: snapshot.products.map((product, index) => index === 0 ? { ...product, name: { en: "<img src=x>", ar: "صوفا" } } : product) }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: snapshot.products.map((product, index) => index === 0 ? { ...product, variants: [{ id: "standard", availability: "maybe" }] } : product) }), AgentCValidationError);
  const sparseProducts = [...snapshot.products];
  delete sparseProducts[1];
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: sparseProducts }), AgentCValidationError);
  const sparseVariants = [...snapshot.products[0]!.variants];
  delete sparseVariants[0];
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: snapshot.products.map((product, index) => index === 0 ? { ...product, variants: sparseVariants } : product) }), AgentCValidationError);
  const sparseTags = [...snapshot.products[0]!.tags.en];
  delete sparseTags[0];
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, products: snapshot.products.map((product, index) => index === 0 ? { ...product, tags: { ...product.tags, en: sparseTags } } : product) }), AgentCValidationError);
  assert.deepEqual(validateCatalogueSnapshot(emptySnapshot()), emptySnapshot());
});

test("tag normalization is exact and supports Arabic orthographic variants without inference", () => {
  assert.equal(normalizeTag("  الأريكة   "), "الاريكه");
  assert.equal(normalizeTag("دولاب ٣ ضلف"), "دولاب 3 ضلف");
  const snapshot = syntheticSnapshot();
  const result = recommendProducts(snapshot, { roomTag: { en: "LIVING   ROOM", ar: "غرفه معيشه" } });
  assert.deepEqual(ids(result), ["alpha-sofa", "beta-chair"]);
});

test("recommendation DOM uses text nodes, localized direction, safe callbacks, and clean disposal", () => {
  const dom = new JSDOM("<div id=root></div>", { url: "https://synthetic.test/" });
  const { document } = dom.window;
  const root = document.getElementById("root")!;
  const snapshot = syntheticSnapshot();
  const result = recommendProducts(snapshot, { categoryId: "seating" });
  const opened: string[] = [];
  const view = mountRecommendationList(document, root, snapshot, result, {
    language: "ar",
    onOpenProduct(id) { opened.push(id); },
  });
  assert.equal(root.querySelector("section")!.lang, "ar");
  assert.equal(root.querySelector("section")!.dir, "rtl");
  assert.match(root.textContent!, /صوفا ألفا/);
  assert.doesNotMatch(root.innerHTML, /<img src=x/);
  const button = root.querySelector<HTMLButtonElement>("button.agent-c-action")!;
  button.click();
  assert.deepEqual(opened, ["alpha-sofa"]);
  view.update(snapshot, recommendProducts(snapshot, {}), "en");
  assert.equal(root.querySelector("section")!.dir, "ltr");
  assert.match(root.textContent!, /neutral catalogue fallback/);
  view.dispose();
  view.dispose();
  assert.equal(root.childElementCount, 0);
  assert.throws(() => view.update(snapshot, result), /disposed/);
  dom.window.close();
});

test("recommendation result renderer rejects unknown products and malformed results", () => {
  const dom = new JSDOM("<div id=root></div>", { url: "https://synthetic.test/" });
  const root = dom.window.document.getElementById("root")!;
  const snapshot = syntheticSnapshot();
  const result = recommendProducts(snapshot, {});
  assert.throws(() => mountRecommendationList(dom.window.document, root, snapshot, { ...result, items: [{ ...result.items[0]!, productId: "missing" }] }), /not in the snapshot/);
  assert.throws(() => mountRecommendationList(dom.window.document, root, snapshot, { ...result, items: "bad" }), /Invalid recommendation items/);
  dom.window.close();
});

test("ranking is independent of catalogue and collection input order", () => {
  const snapshot = syntheticSnapshot();
  const reversed = {
    ...snapshot,
    products: [...snapshot.products].reverse(),
    collections: [...snapshot.collections].reverse(),
  };
  assert.deepEqual(
    recommendProducts(snapshot, { productId: "alpha-sofa", cart: [{ productId: "gamma-table" }] }),
    recommendProducts(reversed, { productId: "alpha-sofa", cart: [{ productId: "gamma-table" }] }),
  );
});

test("malformed cart entries produce a specific honest issue rather than a crash", () => {
  const snapshot = syntheticSnapshot();
  assert.deepEqual(recommendProducts(snapshot, { cart: [null] }).issues, ["invalid-cart-line"]);
  assert.deepEqual(recommendProducts(snapshot, { cart: [{ productId: "alpha-sofa", extra: true }] }).issues, ["invalid-cart-line"]);
  const sparseCart = [{ productId: "alpha-sofa" }];
  delete sparseCart[0];
  assert.deepEqual(recommendProducts(snapshot, { cart: sparseCart }).issues, ["invalid-cart-line"]);
});

test("renderer rejects forged availability, reasons, modes, and context", () => {
  const dom = new JSDOM("<div id=root></div>", { url: "https://synthetic.test/" });
  const root = dom.window.document.getElementById("root")!;
  const snapshot = syntheticSnapshot();
  const result = recommendProducts(snapshot, { categoryId: "seating" });
  const mount = (value: unknown) => mountRecommendationList(dom.window.document, root, snapshot, value);
  assert.throws(() => mount({ ...result, items: result.items.map((item, index) => index === 0 ? {
    ...item,
    availability: item.availability === "available" ? "unknown" : "available",
  } : item) }), /availability does not match/);
  assert.throws(() => mount({ ...result, items: result.items.map((item, index) => index === 0 ? {
    ...item,
    reasonCodes: ["invented-reason"],
  } : item) }), /Unknown recommendation reason/);
  assert.throws(() => mount({ ...result, mode: "unavailable" }), /mode and items/);
  assert.throws(() => mount({ ...result, context: { ...result.context, cartProductIds: ["missing-product"] } }), /Invalid recommendation context/);
  assert.throws(() => mount({ ...result, items: [result.items[0], result.items[0]] }), /Duplicate recommendation product/);
  const sparseItems = [...result.items];
  delete sparseItems[0];
  assert.throws(() => mount({ ...result, items: sparseItems }), /Invalid recommendation result list/);
  dom.window.close();
});

test("a failed recommendation update leaves the previous usable view intact", () => {
  const dom = new JSDOM("<div id=root></div>", { url: "https://synthetic.test/" });
  const root = dom.window.document.getElementById("root")!;
  const snapshot = syntheticSnapshot();
  const result = recommendProducts(snapshot, {});
  assert.throws(() => mountRecommendationList(dom.window.document, root, snapshot, result, { language: null as never }), /Invalid language/);
  const view = mountRecommendationList(dom.window.document, root, snapshot, result);
  const before = root.innerHTML;
  assert.throws(() => view.update(snapshot, result, "fr" as never), /Invalid language/);
  assert.equal(root.innerHTML, before);
  view.dispose();
  dom.window.close();
});
