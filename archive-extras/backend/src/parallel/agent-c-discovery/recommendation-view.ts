/** Safe native-DOM presentation for validated deterministic recommendation results. */
import { textElement } from "../../browser/dom.js";
import { RECOMMENDATION_REASON_CODES } from "./recommendations.js";
import { compileCatalogueSnapshot, validateRecommendationContext } from "./validation.js";
import {
  applyLanguage,
  actionButton,
  localized,
  nextDomId,
} from "./view-utils.js";
import type {
  CatalogueProduct,
  CompiledCatalogue,
  DisposableComponent,
  Language,
  LocalizedText,
  RecommendationItem,
  RecommendationReasonCode,
  RecommendationResult,
  RecommendationViewOptions,
  ValidatedRecommendationContext,
} from "./types.js";

export interface RecommendationListHandle extends DisposableComponent {
  update(snapshot: unknown, result: unknown, language?: Language): void;
}

const REASON_TEXT: Record<RecommendationReasonCode, LocalizedText> = {
  "same-category": { en: "Same category", ar: "نفس الفئة" },
  "shared-room-tag": { en: "Supported room tag", ar: "وسم الغرفة المدعوم" },
  "shared-current-product-tag": { en: "Shared product tag", ar: "وسم المنتج المشترك" },
  "shared-current-product-collection": { en: "Shared curated collection", ar: "مجموعة منسقة مشتركة" },
  "shared-cart-tag": { en: "Related to current cart tags", ar: "مرتبط بوسوم السلة الحالية" },
  "shared-cart-collection": { en: "Related to current cart collections", ar: "مرتبط بمجموعات السلة الحالية" },
  "neutral-fallback": { en: "Neutral catalogue fallback", ar: "بديل عام من الكتالوج" },
};

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid recommendation result.");
  return value as Record<string, unknown>;
}

function denseArray(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid recommendation result list.");
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) throw new Error("Invalid recommendation result list.");
  }
  return value;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.includes(key)) || allowed.some((key) => !Object.hasOwn(value, key))) {
    throw new Error("Invalid recommendation result fields.");
  }
}

function strings(value: unknown, maximum: number): readonly string[] {
  const input = denseArray(value);
  if (input.length > maximum || input.some((entry) => (
    typeof entry !== "string"
    || entry.length < 1
    || entry.length > 80
    || /[\u0000-\u001F\u007F<>]/u.test(entry)
  ))) {
    throw new Error("Invalid recommendation result list.");
  }
  return input as readonly string[];
}

function readLanguage(value: Language | undefined, fallback: Language): Language {
  const language = value === undefined ? fallback : value;
  if (language !== "en" && language !== "ar") throw new Error("Invalid language.");
  return language;
}

function actualAvailability(product: CatalogueProduct): "available" | "unknown" | "unavailable" {
  if (product.variants.some((variant) => variant.availability === "available")) return "available";
  if (product.variants.some((variant) => variant.availability === "unknown")) return "unknown";
  return "unavailable";
}

function sameRoom(left: LocalizedText | null, right: LocalizedText | null): boolean {
  if (left === null || right === null) return left === right;
  return left.en === right.en && left.ar === right.ar;
}

/** Validate the result's context summary without trusting a caller-supplied projection. */
function readContext(value: unknown, compiled: CompiledCatalogue): ValidatedRecommendationContext {
  const input = object(value);
  exactKeys(input, ["productId", "categoryId", "roomTag", "cartProductIds"]);
  const productId = input.productId;
  const categoryId = input.categoryId;
  if ((productId !== null && typeof productId !== "string") || (categoryId !== null && typeof categoryId !== "string")) {
    throw new Error("Invalid recommendation context.");
  }
  const cartProductIds = denseArray(input.cartProductIds);
  const validated = validateRecommendationContext(compiled, {
    productId,
    categoryId,
    roomTag: input.roomTag,
    cart: cartProductIds.map((productId) => ({ productId })),
  });
  if (!validated.ok) throw new Error("Invalid recommendation context.");
  const context = validated.context;
  const roomTag = input.roomTag as LocalizedText | null;
  if (context.productId !== productId || context.categoryId !== categoryId || !sameRoom(context.roomTag, roomTag)
    || context.cartProductIds.length !== cartProductIds.length
    || context.cartProductIds.some((id, index) => id !== cartProductIds[index])) {
    throw new Error("Recommendation context was changed during validation.");
  }
  return context;
}

function readResult(value: unknown, compiled: CompiledCatalogue): RecommendationResult {
  const result = object(value);
  exactKeys(result, ["mode", "items", "issues", "context"]);
  const mode = result.mode;
  if (mode !== "contextual" && mode !== "neutral" && mode !== "unavailable") throw new Error("Invalid recommendation mode.");
  if (!Array.isArray(result.items)) throw new Error("Invalid recommendation items.");
  const rawItems = denseArray(result.items);
  if (rawItems.length > 12) throw new Error("Invalid recommendation items.");
  const seen = new Set<string>();
  const items = rawItems.map((entry): RecommendationItem => {
    const item = object(entry);
    exactKeys(item, ["productId", "score", "availability", "reasonCodes"]);
    if (typeof item.productId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/u.test(item.productId)) {
      throw new Error("Invalid recommendation product ID.");
    }
    if (seen.has(item.productId)) throw new Error("Duplicate recommendation product ID.");
    seen.add(item.productId);
    const product = compiled.productsById.get(item.productId);
    if (product === undefined) throw new Error("Recommendation product is not in the snapshot.");
    if (!Number.isSafeInteger(item.score) || (item.score as number) < 0 || (item.score as number) > 1000) {
      throw new Error("Invalid recommendation score.");
    }
    const availability = actualAvailability(product);
    if (availability === "unavailable" || item.availability !== availability) {
      throw new Error("Recommendation availability does not match the snapshot.");
    }
    const reasonCodes = strings(item.reasonCodes, 6).map((code) => {
      if (!RECOMMENDATION_REASON_CODES.includes(code as RecommendationReasonCode)) throw new Error("Unknown recommendation reason.");
      return code as RecommendationReasonCode;
    });
    if (new Set(reasonCodes).size !== reasonCodes.length) throw new Error("Duplicate recommendation reason.");
    if (mode === "neutral" && ((item.score as number) !== 0 || reasonCodes.length !== 1 || reasonCodes[0] !== "neutral-fallback")) {
      throw new Error("Neutral recommendation projection is inconsistent.");
    }
    if (mode === "contextual" && ((item.score as number) <= 0 || reasonCodes.includes("neutral-fallback"))) {
      throw new Error("Contextual recommendation projection is inconsistent.");
    }
    return {
      productId: item.productId,
      score: item.score as number,
      availability,
      reasonCodes: Object.freeze([...reasonCodes]),
    };
  });
  if ((mode === "unavailable" && items.length !== 0) || (mode !== "unavailable" && items.length === 0)) {
    throw new Error("Recommendation mode and items are inconsistent.");
  }
  return {
    mode,
    items: Object.freeze(items),
    issues: Object.freeze([...strings(result.issues, 16)]),
    context: readContext(result.context, compiled),
  };
}

function statusText(result: RecommendationResult, language: Language): string {
  if (result.mode === "unavailable") {
    return language === "ar" ? "لا توجد توصيات متاحة من البيانات الحالية." : "No recommendations are available from the current data.";
  }
  if (result.mode === "neutral") return language === "ar" ? "عرض بديل عام من الكتالوج." : "Showing a neutral catalogue fallback.";
  return language === "ar" ? "مبنية فقط على سياق الصفحة والسلة الحاليين." : "Based only on the current page and cart context.";
}

function availabilityText(value: "available" | "unknown", language: Language): string {
  if (value === "unknown") return language === "ar" ? "توفر البديل غير مؤكد" : "Variant availability is not confirmed";
  return language === "ar" ? "يوجد بديل متاح" : "An available variant is listed";
}

function reasonText(codes: readonly RecommendationReasonCode[], language: Language): string {
  return codes.map((code) => REASON_TEXT[code][language]).join(" · ");
}

function render(
  document: Document,
  compiled: CompiledCatalogue,
  result: RecommendationResult,
  language: Language,
  options: RecommendationViewOptions,
): HTMLElement {
  const section = textElement(document, "section", "");
  section.className = "agent-c-discovery agent-c-recommendations";
  applyLanguage(section, language);
  const heading = textElement(document, "h2", language === "ar" ? "قطعات مقترحة" : "Suggested pieces");
  heading.id = nextDomId(document, "agent-c-recommendations-title");
  section.setAttribute("aria-labelledby", heading.id);
  const status = textElement(document, "p", statusText(result, language));
  status.className = "agent-c-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  section.append(heading, status);
  if (result.issues.length > 0) {
    const issue = textElement(document, "p", language === "ar" ? "تم تجاهل بعض سياق الدخل." : "Some context input was ignored.");
    issue.className = "agent-c-status agent-c-issues";
    section.append(issue);
  }
  const list = textElement(document, "ul", "");
  list.className = "agent-c-recommendation-list";
  for (const item of result.items) {
    const product = compiled.productsById.get(item.productId)!;
    const row = textElement(document, "li", "");
    const card = textElement(document, "article", "");
    card.className = "agent-c-product-card";
    card.dataset.productId = product.id;
    card.dataset.availability = item.availability;
    const title = textElement(document, "h3", localized(product.name, language));
    const category = textElement(document, "p", localized(product.category, language));
    category.className = "agent-c-meta";
    const availability = textElement(document, "p", availabilityText(item.availability, language));
    availability.className = "agent-c-meta";
    const reasons = textElement(document, "p", reasonText(item.reasonCodes, language));
    reasons.className = "agent-c-reasons";
    card.append(title, category, availability, reasons);
    if (options.onOpenProduct !== undefined) {
      const button = actionButton(document, language === "ar" ? "عرض التفاصيل" : "View details", (source) => {
        options.onOpenProduct!(product.id, source);
      });
      button.className = "agent-c-action";
      card.append(button);
    }
    row.append(card);
    list.append(row);
  }
  if (result.items.length > 0) section.append(list);
  return section;
}

/** Mounting never installs a global listener or performs navigation itself. */
export function mountRecommendationList(
  document: Document,
  root: HTMLElement,
  snapshot: unknown,
  result: unknown,
  options: RecommendationViewOptions = {},
): RecommendationListHandle {
  let language = readLanguage(options.language, "en");
  let compiled: CompiledCatalogue | undefined = compileCatalogueSnapshot(snapshot);
  let disposed = false;
  const draw = (nextSnapshot: unknown, nextResult: unknown, nextLanguage?: Language): void => {
    if (disposed) throw new Error("Recommendation view is disposed.");
    const nextCompiled = compileCatalogueSnapshot(nextSnapshot);
    const parsed = readResult(nextResult, nextCompiled);
    const nextLanguageValue = readLanguage(nextLanguage, language);
    // Build and validate everything before replacing the currently usable view.
    const section = render(document, nextCompiled, parsed, nextLanguageValue, options);
    compiled = nextCompiled;
    language = nextLanguageValue;
    root.replaceChildren(section);
  };
  draw(snapshot, result);
  root.classList.add("agent-c-mount");
  root.dataset.agentCMounted = "recommendations";
  return {
    update: draw,
    dispose() {
      if (disposed) return;
      disposed = true;
      compiled = undefined;
      root.replaceChildren();
      root.classList.remove("agent-c-mount");
      delete root.dataset.agentCMounted;
    },
  };
}
