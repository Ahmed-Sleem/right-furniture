/** Collection list/detail views with stable IDs and no purchase or routing authority. */
import { buttonElement, textElement } from "../../browser/dom.js";
import { compileCatalogueSnapshot } from "./validation.js";
import {
  collectionLink,
  productAvailability,
  productCard,
  rationaleText,
} from "./collection-shared.js";
import { readLanguage, createRenderOwner, applyLanguage, focusHeading, nextDomId } from "./view-utils.js";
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
  const owner = createRenderOwner(document, root);

  const prepare = (): void => {
    if (disposed || compiled === undefined) throw new Error("Collection view is disposed.");
  };
  const commit = (section: HTMLElement, stage: ReturnType<typeof owner.stage>): void => {
    root.classList.add("agent-c-mount", "agent-c-collection-view");
    root.dataset.agentCMounted = "collection-view";
    applyLanguage(root, language);
    root.replaceChildren(section);
    stage.commit();
  };
  const backButton = (collectionId: string, active: () => boolean): HTMLButtonElement => {
    const button = buttonElement(document, language === "ar" ? "العودة إلى المجموعات" : "Back to collections");
    button.className = "agent-c-back";
    button.addEventListener("click", () => {
      if (!button.isConnected || !active()) return;
      const returnFocus = opener;
      try {
        options.onBack?.(collectionId, button);
      } finally {
        if (!disposed && active()) {
          drawList(true, returnFocus);
          selectedId = null;
          opener = undefined;
        }
      }
    });
    return button;
  };
  const drawNotFound = (focus: boolean): void => {
    prepare();
    const stage = owner.stage();
    const section = textElement(document, "section", "");
    section.className = "agent-c-discovery agent-c-collection-detail";
    const heading = textElement(document, "h2", language === "ar" ? "المجموعة غير متاحة" : "Collection unavailable");
    heading.id = nextDomId(document, "agent-c-collection-not-found");
    const status = textElement(document, "p", language === "ar" ? "هذه المجموعة غير موجودة في البيانات الحالية." : "This collection is not present in the current data.");
    status.className = "agent-c-status";
    status.setAttribute("role", "status");
    section.setAttribute("aria-labelledby", heading.id);
    section.append(backButton(selectedId ?? "", stage.active), heading, status);
    commit(section, stage);
    if (focus) focusHeading(heading);
  };
  const drawDetail = (collection: CatalogueCollection, focus: boolean): void => {
    prepare();
    const stage = owner.stage();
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
      const card = productCard(document, product, memberId, language, options.onOpenProduct, stage.active);
      card.classList.add("agent-c-collection-member");
      item.append(card);
      members.append(item);
    }
    section.append(backButton(collection.id, stage.active), heading, description, rationale);
    if (availableCount === 0) {
      const status = textElement(document, "p", language === "ar" ? "لا يوجد أعضاء متاحون حالياً؛ تبقى الأعضاء المدرجة دون تبديل." : "No members are currently available; listed members remain unchanged.");
      status.className = "agent-c-status";
      status.setAttribute("role", "status");
      section.append(status);
    }
    section.append(members);
    commit(section, stage);
    if (focus) focusHeading(heading);
  };
  const drawList = (focus: boolean, returnFocus?: HTMLElement): void => {
    prepare();
    const stage = owner.stage();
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
          if (!disposed && stage.active()) showCollection(collectionId, source);
        }, stage.active);
        const description = textElement(document, "p", collection.description[language]);
        description.className = "agent-c-description";
        item.append(link, description);
        list.append(item);
      }
      section.append(list);
    }
    commit(section, stage);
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
    drawList(true, returnFocus);
    selectedId = null;
    opener = undefined;
  };
  const update = (nextSnapshot: unknown, nextLanguage?: Language): void => {
    if (disposed) throw new Error("Collection view is disposed.");
    const nextCompiled = compileCatalogueSnapshot(nextSnapshot);
    const nextLanguageValue = readLanguage(nextLanguage, language);
    const hadFocus = root.contains(document.activeElement);
    const previousCompiled = compiled; const previousLanguage = language;
    compiled = nextCompiled;
    language = nextLanguageValue;
    try {
      if (selectedId !== null) {
        const collection = compiled.collectionsById.get(selectedId);
        if (collection === undefined) drawNotFound(hadFocus);
        else drawDetail(collection, hadFocus);
      } else drawList(hadFocus);
    } catch (error) { compiled = previousCompiled; language = previousLanguage; throw error; }
  };
  try { drawList(false); } catch (error) { owner.release(); throw error; }
  return { showCollection, showCollectionList, update, dispose() {
    if (disposed) return;
    disposed = true;
    owner.release();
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
