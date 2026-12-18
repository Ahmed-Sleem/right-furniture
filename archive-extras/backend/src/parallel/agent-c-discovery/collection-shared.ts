/** Shared safe rendering primitives for curated collection components. */
import { textElement } from "../../browser/dom.js";
import type { CatalogueCollection, CatalogueProduct, Language, LocalizedText } from "./types.js";
import { actionButton, collectionHash, localized, sameOriginHref } from "./view-utils.js";

export type CollectionSelect = (collectionId: string, source: HTMLElement) => void;

export function collectionLink(
  document: Document,
  collection: CatalogueCollection,
  language: Language,
  linkForCollection: ((collectionId: string) => string) | undefined,
  onSelect: CollectionSelect | undefined,
): HTMLAnchorElement {
  const anchor = textElement(document, "a", localized(collection.title, language));
  anchor.className = "agent-c-collection-link";
  anchor.dataset.collectionId = collection.id;
  anchor.href = sameOriginHref(document, linkForCollection?.(collection.id) ?? collectionHash(collection.id));
  if (onSelect !== undefined) {
    anchor.addEventListener("click", (event) => {
      const mouse = event as MouseEvent;
      if (event.defaultPrevented || !anchor.isConnected || (mouse.button !== undefined && mouse.button !== 0)
        || mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey) return;
      event.preventDefault();
      onSelect(collection.id, anchor);
    });
  }
  return anchor;
}

export function rationaleText(collection: CatalogueCollection, language: Language): string {
  return collection.basis.map((entry) => {
    if (entry.kind === "shared-category") {
      return language === "ar" ? `الفئة المشتركة: ${localized(entry.label, language)}` : `Shared category: ${localized(entry.label, language)}`;
    }
    if (entry.kind === "shared-room-tag") {
      return language === "ar" ? `وسم غرفة مدعوم مشترك: ${localized(entry.tag, language)}` : `Shared supported room tag: ${localized(entry.tag, language)}`;
    }
    return language === "ar" ? `وسم مدعوم مشترك: ${localized(entry.tag, language)}` : `Shared supported tag: ${localized(entry.tag, language)}`;
  }).join(" · ");
}

export function productAvailability(product: CatalogueProduct | undefined): "available" | "unavailable" | "unknown" {
  if (product === undefined || product.variants.every((variant) => variant.availability === "unavailable")) return "unavailable";
  return product.variants.some((variant) => variant.availability === "available") ? "available" : "unknown";
}

export function availabilityText(value: "available" | "unavailable" | "unknown", language: Language): string {
  if (value === "unavailable") return language === "ar" ? "غير متاح حالياً" : "Currently unavailable";
  if (value === "unknown") return language === "ar" ? "توفر البديل غير مؤكد" : "Availability is not confirmed";
  return language === "ar" ? "يوجد بديل متاح" : "An available variant is listed";
}

export function productCard(
  document: Document,
  product: CatalogueProduct | undefined,
  memberId: string,
  language: Language,
  onOpenProduct: ((productId: string, source: HTMLElement) => void) | undefined,
): HTMLElement {
  const card = textElement(document, "article", "");
  card.className = "agent-c-product-card agent-c-collection-member";
  card.dataset.productId = memberId;
  const availability = productAvailability(product);
  card.dataset.availability = availability;
  const title = textElement(document, "h3", product === undefined ? memberId : localized(product.name, language));
  card.append(title);
  if (product !== undefined) {
    const category = textElement(document, "p", localized(product.category, language));
    category.className = "agent-c-meta";
    card.append(category);
  }
  const status = textElement(document, "p", availabilityText(availability, language));
  status.className = "agent-c-meta agent-c-availability";
  card.append(status);
  if (availability !== "unavailable" && onOpenProduct !== undefined) {
    const button = actionButton(document, language === "ar" ? "عرض التفاصيل" : "View details", (source) => {
      onOpenProduct(memberId, source);
    });
    button.className = "agent-c-action";
    card.append(button);
  }
  return card;
}

export function localizedStatus(language: Language, english: string, arabic: string): string {
  const value: LocalizedText = { en: english, ar: arabic };
  return localized(value, language);
}
