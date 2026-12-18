import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  AgentCValidationError,
  collectionHash,
  collectionIdFromHash,
  mountCollectionsBrowser,
  mountCollectionsMenu,
  mountCollectionView,
  productCard,
  validateCatalogueSnapshot,
} from "../src/parallel/agent-c-discovery/index.js";
import { emptySnapshot, syntheticSnapshot, withAvailability } from "./parallel-agent-c/fixtures.js";

function dom() {
  return new JSDOM("<button id=outside>Outside</button><div id=root></div>", { url: "https://synthetic.test/" });
}

test("Collections menu is a semantic disclosure with stable links and keyboard focus", () => {
  const browser = dom();
  const { document } = browser.window;
  const root = document.getElementById("root")!;
  const opened: string[] = [];
  const menu = mountCollectionsMenu(document, root, syntheticSnapshot(), {
    onOpenCollection(id) { opened.push(id); },
  });
  const trigger = root.querySelector<HTMLButtonElement>(".agent-c-menu-trigger")!;
  const panel = root.querySelector<HTMLElement>(".agent-c-menu-panel")!;
  const links = [...root.querySelectorAll<HTMLAnchorElement>(".agent-c-collection-link")];
  assert.equal(links.length, 4);
  assert.equal(links[0]!.href, "https://synthetic.test/#agent-c-collection-living-edit");
  assert.equal(root.querySelector("[role=menu]"), null);
  assert.ok(root.querySelector("nav.agent-c-menu-panel"));
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.equal(panel.hidden, true);
  trigger.click();
  assert.equal(panel.hidden, false);
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  trigger.dispatchEvent(new browser.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  assert.equal(document.activeElement, links[0]);
  panel.dispatchEvent(new browser.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  assert.equal(document.activeElement, links[1]);
  panel.dispatchEvent(new browser.window.KeyboardEvent("keydown", { key: "End", bubbles: true }));
  assert.equal(document.activeElement, links.at(-1));
  panel.dispatchEvent(new browser.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(panel.hidden, true);
  assert.equal(document.activeElement, trigger);
  trigger.click();
  links[0]!.click();
  assert.deepEqual(opened, ["living-edit"]);
  assert.equal(panel.hidden, true);
  menu.update(syntheticSnapshot(), "ar");
  assert.equal(root.lang, "ar");
  assert.equal(root.dir, "rtl");
  assert.match(root.textContent!, /مجموعة المعيشة/);
  menu.dispose();
  menu.dispose();
  assert.equal(root.childElementCount, 0);
  browser.window.close();
});

test("menu supports empty data, safe same-origin links, and rejects unsafe targets", () => {
  const browser = dom();
  const { document } = browser.window;
  const root = document.getElementById("root")!;
  const empty = mountCollectionsMenu(document, root, emptySnapshot());
  assert.match(root.textContent!, /No collections are available/);
  assert.equal(root.querySelectorAll("a").length, 0);
  empty.dispose();
  assert.throws(() => mountCollectionsMenu(document, root, syntheticSnapshot(), { linkForCollection: () => "javascript:alert(1)" }), /origin|invalid/i);
  assert.throws(() => mountCollectionsMenu(document, root, syntheticSnapshot(), { linkForCollection: () => "https://outside.test/collection" }), /origin/i);
  const safe = mountCollectionsMenu(document, root, syntheticSnapshot(), { linkForCollection: (id) => `/collections/${id}` });
  assert.equal(root.querySelector<HTMLAnchorElement>("a")!.href, "https://synthetic.test/collections/living-edit");
  safe.dispose();
  assert.equal(collectionHash("living-edit"), "#agent-c-collection-living-edit");
  assert.equal(collectionIdFromHash("#agent-c-collection-living-edit"), "living-edit");
  assert.equal(collectionIdFromHash("#other"), null);
  assert.throws(() => collectionHash("BAD ID"), /Invalid collection ID/);
  browser.window.close();
});

test("collection list/detail renders bilingual copy, verified rationale, members, and individual detail callbacks", () => {
  const browser = dom();
  const { document } = browser.window;
  const root = document.getElementById("root")!;
  const openedCollections: string[] = [];
  const openedProducts: string[] = [];
  let collectionSourceConnected = false;
  const view = mountCollectionView(document, root, syntheticSnapshot(), {
    onOpenCollection(id, source) {
      openedCollections.push(id);
      collectionSourceConnected = source.isConnected;
    },
    onOpenProduct(id) { openedProducts.push(id); },
  });
  assert.match(root.textContent!, /A curated browsing group/);
  const livingLink = [...root.querySelectorAll<HTMLAnchorElement>("a")].find((link) => link.dataset.collectionId === "living-edit")!;
  livingLink.click();
  assert.deepEqual(openedCollections, ["living-edit"]);
  assert.equal(collectionSourceConnected, true);
  assert.match(root.textContent!, /Living edit/);
  assert.match(root.textContent!, /Shared supported tag: living room/);
  assert.equal(root.querySelectorAll(".agent-c-collection-member").length, 3);
  const lamp = root.querySelector<HTMLElement>('[data-product-id="epsilon-lamp"]')!;
  assert.equal(lamp.dataset.availability, "unavailable");
  assert.match(lamp.textContent!, /Currently unavailable/);
  assert.equal(lamp.querySelector("button"), null);
  const chair = root.querySelector<HTMLElement>('[data-product-id="beta-chair"]')!;
  assert.equal(chair.dataset.availability, "unknown");
  assert.match(chair.textContent!, /Availability is not confirmed/);
  assert.ok(chair.querySelector("button"));
  const sofa = root.querySelector<HTMLElement>('[data-product-id="alpha-sofa"]')!;
  sofa.querySelector<HTMLButtonElement>("button")!.click();
  assert.deepEqual(openedProducts, ["alpha-sofa"]);
  assert.equal(root.querySelector('[data-rf-action="add"]'), null);
  assert.doesNotMatch(root.textContent!, /Add to cart|bundle discount/i);
  view.showCollectionList();
  assert.match(root.textContent!, /Collections/);
  const unavailableSnapshot = withAvailability(
    withAvailability(syntheticSnapshot(), "alpha-sofa", "unavailable"),
    "beta-chair",
    "unavailable",
  );
  view.update(unavailableSnapshot, "ar");
  assert.equal(root.dir, "rtl");
  view.showCollection("living-edit");
  assert.match(root.textContent!, /مجموعة المعيشة/);
  assert.match(root.textContent!, /لا يوجد أعضاء متاحون حالياً/);
  assert.equal(root.querySelector('[data-product-id="alpha-sofa"] button'), null);
  view.showCollection("missing-collection");
  assert.match(root.textContent!, /المجموعة غير متاحة/);
  view.dispose();
  assert.equal(root.childElementCount, 0);
  browser.window.close();
});

test("all-unavailable collections retain members without substitution or purchase actions", () => {
  const browser = dom();
  const root = browser.window.document.getElementById("root")!;
  const view = mountCollectionView(browser.window.document, root, syntheticSnapshot());
  view.showCollection("lamp-edit");
  assert.equal(root.querySelectorAll(".agent-c-collection-member").length, 1);
  assert.match(root.textContent!, /Epsilon Lamp/);
  assert.match(root.textContent!, /No members are currently available/);
  assert.equal(root.querySelector(".agent-c-action"), null);
  assert.doesNotMatch(root.textContent!, /Alpha Sofa/);
  view.dispose();
  browser.window.close();
});

test("back callback and focus return work through the composed browser", () => {
  const browser = dom();
  const { document } = browser.window;
  const root = document.getElementById("root")!;
  const backs: string[] = [];
  const view = mountCollectionsBrowser(document, root, syntheticSnapshot(), {
    onBack(id) { backs.push(id); },
  });
  const trigger = root.querySelector<HTMLButtonElement>(".agent-c-menu-trigger")!;
  trigger.click();
  root.querySelector<HTMLAnchorElement>('[data-collection-id="living-edit"]')!.click();
  assert.match(root.querySelector(".agent-c-collection-detail")!.textContent!, /Living edit/);
  const back = root.querySelector<HTMLButtonElement>(".agent-c-back")!;
  back.click();
  assert.deepEqual(backs, ["living-edit"]);
  assert.match(root.querySelector(".agent-c-collection-list-view")!.textContent!, /Collections/);
  assert.equal(document.activeElement, trigger);
  view.showCollection("wood-edit");
  assert.match(root.querySelector(".agent-c-collection-detail")!.textContent!, /Wood edit/);
  view.showCollectionList();
  view.dispose();
  view.dispose();
  assert.equal(root.childElementCount, 0);
  browser.window.close();
});

test("collection validation fails closed for malformed member and basis input", () => {
  const browser = dom();
  const root = browser.window.document.getElementById("root")!;
  const snapshot = syntheticSnapshot();
  assert.throws(() => mountCollectionView(browser.window.document, root, {
    ...snapshot,
    collections: snapshot.collections.map((collection) => collection.id === "living-edit"
      ? { ...collection, memberIds: [...collection.memberIds, "missing-product"] }
      : collection),
  }), AgentCValidationError);
  assert.throws(() => mountCollectionView(browser.window.document, root, {
    ...snapshot,
    collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, basis: [] } : collection),
  }), AgentCValidationError);
  browser.window.close();
});

test("shared-room rationale is validated against every member and rendered in both languages", () => {
  const snapshot = syntheticSnapshot();
  const roomSnapshot = {
    ...snapshot,
    collections: [{
      id: "room-edit",
      title: { en: "Room edit", ar: "مجموعة الغرفة" },
      description: { en: "Synthetic room group.", ar: "مجموعة غرفة تجريبية." },
      memberIds: ["alpha-sofa", "beta-chair"],
      basis: [{ kind: "shared-room-tag" as const, tag: { en: "living room", ar: "غرفة معيشة" } }],
    }],
  };
  assert.doesNotThrow(() => validateCatalogueSnapshot(roomSnapshot));
  const browser = dom();
  const root = browser.window.document.getElementById("root")!;
  const view = mountCollectionView(browser.window.document, root, roomSnapshot);
  view.showCollection("room-edit");
  assert.match(root.textContent!, /Shared supported room tag: living room/);
  view.update(roomSnapshot, "ar");
  assert.match(root.textContent!, /وسم غرفة مدعوم مشترك: غرفة معيشة/);
  assert.throws(() => validateCatalogueSnapshot({
    ...roomSnapshot,
    collections: [{ ...roomSnapshot.collections[0]!, memberIds: ["alpha-sofa", "gamma-table"] }],
  }), AgentCValidationError);
  view.dispose();
  browser.window.close();
});

test("category identity and category rationale cannot disagree", () => {
  const snapshot = syntheticSnapshot();
  assert.throws(() => validateCatalogueSnapshot({
    ...snapshot,
    collections: [],
    products: snapshot.products.map((product) => product.id === "beta-chair" ? {
      ...product,
      category: { en: "Chairs", ar: "كراسي" },
    } : product),
  }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({
    ...snapshot,
    collections: snapshot.collections.map((collection) => collection.id === "seating-edit" ? {
      ...collection,
      basis: [{ kind: "shared-category" as const, categoryId: "seating", label: { en: "Dining", ar: "طعام" } }],
    } : collection),
  }), AgentCValidationError);
  assert.throws(() => validateCatalogueSnapshot({
    ...snapshot,
    collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? {
      ...collection,
      basis: [
        { kind: "shared-tag" as const, tag: { en: "living room", ar: "غرفة معيشة" } },
        { kind: "shared-room-tag" as const, tag: { en: "living room", ar: "غرفة معيشة" } },
      ],
    } : collection),
  }), AgentCValidationError);
});

test("sparse collection arrays fail closed", () => {
  const snapshot = syntheticSnapshot();
  const sparseMembers = [...snapshot.collections[0]!.memberIds];
  delete sparseMembers[0];
  assert.throws(() => validateCatalogueSnapshot({
    ...snapshot,
    collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, memberIds: sparseMembers } : collection),
  }), AgentCValidationError);
  const sparseBasis = [...snapshot.collections[0]!.basis];
  delete sparseBasis[0];
  assert.throws(() => validateCatalogueSnapshot({
    ...snapshot,
    collections: snapshot.collections.map((collection) => collection.id === "living-edit" ? { ...collection, basis: sparseBasis } : collection),
  }), AgentCValidationError);
  const sparseCollections = [...snapshot.collections];
  delete sparseCollections[0];
  assert.throws(() => validateCatalogueSnapshot({ ...snapshot, collections: sparseCollections }), AgentCValidationError);
});

test("direct product cards render markup-like text only as text", () => {
  const browser = dom();
  const { document } = browser.window;
  const product = syntheticSnapshot().products[0]!;
  const unsafeText = '<img src=x onerror="globalThis.compromised=true">';
  const card = productCard(document, {
    ...product,
    name: { en: unsafeText, ar: "صوفا" },
  }, product.id, "en", undefined);
  assert.equal(card.querySelector("img"), null);
  assert.equal(card.querySelector("h3")!.textContent, unsafeText);
  assert.equal((browser.window as unknown as { compromised?: boolean }).compromised, undefined);
  browser.window.close();
});

test("invalid collection IDs fail closed and failed menu updates are non-destructive", () => {
  const browser = dom();
  const { document } = browser.window;
  const root = document.getElementById("root")!;
  assert.throws(() => mountCollectionsMenu(document, root, syntheticSnapshot(), { language: null as never }), /Invalid language/);
  assert.throws(() => mountCollectionView(document, root, syntheticSnapshot(), { language: null as never }), /Invalid language/);
  const view = mountCollectionView(document, root, syntheticSnapshot());
  assert.throws(() => view.showCollection("BAD ID"), /Invalid collection ID/);
  view.dispose();
  let unsafe = false;
  const menu = mountCollectionsMenu(document, root, syntheticSnapshot(), {
    linkForCollection: (id) => unsafe ? "javascript:alert(1)" : `/collections/${id}`,
  });
  const before = root.innerHTML;
  unsafe = true;
  assert.throws(() => menu.update(syntheticSnapshot()), /origin|invalid/i);
  assert.equal(root.innerHTML, before);
  menu.dispose();
  browser.window.close();
});
