/** Collection list/detail views with stable IDs and no purchase or routing authority. */
import { buttonElement, textElement } from "../../browser/dom.js";
import { compileCatalogueSnapshot } from "./validation.js";
import {
  collectionLink,
  productAvailability,
  productCard,
  rationaleText,
} from "./collection-shared.js";
import { applyLanguage, focusHeading, nextDomId } from "./view-utils.js";
import type {
  CatalogueCollection,
  CollectionNavigationOptions,
  CompiledCatalogue,
  DisposableComponent,
  Language,
} from "./types.js";

export interface CollectionViewHandle extends DisposableComponent {
  showCollection(collectionId: string, opener?: HTMLElement): void;
  showCollectionList(): void;
  update(snapshot: unknown, language?: Language): void;
}

function readLanguage(value: Language | undefined, fallback: Language): Language {
  const language = value === undefined ? fallback : value;
  if (language !== "en" && language !== "ar") throw new Error("Invalid language.");
  return language;
}

function validCollectionId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/u.test(value);
}

function canRestoreFocus(element: HTMLElement | undefined): element is HTMLElement {
  return element !== undefined && element.isConnected && element.closest("[hidden]") === null;
}

export function mountCollectionView(
  document: Document,
  root: HTMLElement,
  snapshot: unknown,
  options: CollectionNavigationOptions = {},
): CollectionViewHandle {
  let compiled: CompiledCatalogue | undefined = compileCatalogueSnapshot(snapshot);
  let language = readLanguage(options.language, "en");
  let selectedId: string | null = null;
  let opener: HTMLElement | undefined;
  let disposed = false;

  const prepare = (): void => {
    if (disposed || compiled === undefined) throw new Error("Collection view is disposed.");
    root.classList.add("agent-c-mount", "agent-c-collection-view");
    root.dataset.agentCMounted = "collection-view";
    applyLanguage(root, language);
  };
  const backButton = (collectionId: string): HTMLButtonElement => {
    const button = buttonElement(document, language === "ar" ? "العودة إلى المجموعات" : "Back to collections");
    button.className = "agent-c-back";
    button.addEventListener("click", () => {
      if (!button.isConnected) return;
      const returnFocus = opener;
      try {
        options.onBack?.(collectionId, button);
      } finally {
        selectedId = null;
        opener = undefined;
        drawList(true, returnFocus);
      }
    });
    return button;
  };
  const drawNotFound = (focus: boolean): void => {
    prepare();
    const section = textElement(document, "section", "");
    section.className = "agent-c-discovery agent-c-collection-detail";
    const heading = textElement(document, "h2", language === "ar" ? "المجموعة غير متاحة" : "Collection unavailable");
    heading.id = nextDomId(document, "agent-c-collection-not-found");
    const status = textElement(document, "p", language === "ar" ? "هذه المجموعة غير موجودة في البيانات الحالية." : "This collection is not present in the current data.");
    status.className = "agent-c-status";
    status.setAttribute("role", "status");
    section.setAttribute("aria-labelledby", heading.id);
    section.append(backButton(selectedId ?? ""), heading, status);
    root.replaceChildren(section);
    if (focus) focusHeading(heading);
  };
  const drawDetail = (collection: CatalogueCollection, focus: boolean): void => {
    prepare();
    const section = textElement(document, "section", "");
    section.className = "agent-c-discovery agent-c-collection-detail";
    section.dataset.collectionId = collection.id;
    const heading = textElement(document, "h2", collection.title[language]);
    heading.id = nextDomId(document, "agent-c-collection-title");
    section.setAttribute("aria-labelledby", heading.id);
    const description = textElement(document, "p", collection.description[language]);
    description.className = "agent-c-description";
    const rationale = textElement(document, "p", rationaleText(collection, language));
    rationale.className = "agent-c-rationale";
    const members = textElement(document, "ul", "");
    members.className = "agent-c-collection-members";
    let availableCount = 0;
    for (const memberId of collection.memberIds) {
      const product = compiled!.productsById.get(memberId);
      if (productAvailability(product) !== "unavailable") availableCount += 1;
      const item = textElement(document, "li", "");
      item.append(productCard(document, product, memberId, language, options.onOpenProduct));
      members.append(item);
    }
    section.append(backButton(collection.id), heading, description, rationale);
    if (availableCount === 0) {
      const status = textElement(document, "p", language === "ar" ? "لا يوجد أعضاء متاحون حالياً؛ تبقى الأعضاء المدرجة دون تبديل." : "No members are currently available; listed members remain unchanged.");
      status.className = "agent-c-status";
      status.setAttribute("role", "status");
      section.append(status);
    }
    section.append(members);
    root.replaceChildren(section);
    if (focus) focusHeading(heading);
  };
  const drawList = (focus: boolean, returnFocus?: HTMLElement): void => {
    prepare();
    const section = textElement(document, "section", "");
    section.className = "agent-c-discovery agent-c-collection-list-view";
    const heading = textElement(document, "h2", language === "ar" ? "المجموعات" : "Collections");
    heading.id = nextDomId(document, "agent-c-collection-list-title");
    section.setAttribute("aria-labelledby", heading.id);
    section.append(heading);
    if (compiled!.snapshot.collections.length === 0) {
      const status = textElement(document, "p", language === "ar" ? "لا توجد مجموعات متاحة." : "No collections are available.");
      status.className = "agent-c-status";
      status.setAttribute("role", "status");
      section.append(status);
    } else {
      const list = textElement(document, "ul", "");
      list.className = "agent-c-collection-list";
      for (const collection of compiled!.snapshot.collections) {
        const item = textElement(document, "li", "");
        const link = collectionLink(document, collection, language, options.linkForCollection, (collectionId, source) => {
          options.onOpenCollection?.(collectionId, source);
          showCollection(collectionId, source);
        });
        const description = textElement(document, "p", collection.description[language]);
        description.className = "agent-c-description";
        item.append(link, description);
        list.append(item);
      }
      section.append(list);
    }
    root.replaceChildren(section);
    if (focus) {
      if (canRestoreFocus(returnFocus)) returnFocus.focus();
      else focusHeading(heading);
    }
  };
  const showCollection = (collectionId: string, source?: HTMLElement): void => {
    if (disposed || compiled === undefined) throw new Error("Collection view is disposed.");
    if (!validCollectionId(collectionId)) throw new Error("Invalid collection ID.");
    if (source !== undefined) opener = source;
    selectedId = collectionId;
    const collection = compiled.collectionsById.get(collectionId);
    if (collection === undefined) drawNotFound(true);
    else drawDetail(collection, true);
  };
  const showCollectionList = (): void => {
    if (disposed) throw new Error("Collection view is disposed.");
    const returnFocus = opener;
    selectedId = null;
    opener = undefined;
    drawList(true, returnFocus);
  };
  const update = (nextSnapshot: unknown, nextLanguage?: Language): void => {
    if (disposed) throw new Error("Collection view is disposed.");
    const nextCompiled = compileCatalogueSnapshot(nextSnapshot);
    const nextLanguageValue = readLanguage(nextLanguage, language);
    const hadFocus = root.contains(document.activeElement);
    compiled = nextCompiled;
    language = nextLanguageValue;
    if (selectedId !== null) {
      const collection = compiled.collectionsById.get(selectedId);
      if (collection === undefined) drawNotFound(hadFocus);
      else drawDetail(collection, hadFocus);
    } else drawList(hadFocus);
  };
  drawList(false);
  return { showCollection, showCollectionList, update, dispose() {
    if (disposed) return;
    disposed = true;
    compiled = undefined;
    selectedId = null;
    opener = undefined;
    root.replaceChildren();
    root.classList.remove("agent-c-mount", "agent-c-collection-view");
    delete root.dataset.agentCMounted;
    root.removeAttribute("lang");
    root.removeAttribute("dir");
  } };
}
