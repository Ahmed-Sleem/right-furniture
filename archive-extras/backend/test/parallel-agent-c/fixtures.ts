import type { Availability, CatalogueSnapshot } from "../../src/parallel/agent-c-discovery/types.js";

/** Synthetic test data only; these are not storefront or final-product records. */
export function syntheticSnapshot(): CatalogueSnapshot {
  return {
    products: [
      {
        id: "alpha-sofa",
        name: { en: "Alpha Sofa", ar: "صوفا ألفا" },
        categoryId: "seating",
        category: { en: "Seating", ar: "جلسة" },
        variants: [{ id: "standard", availability: "available" }],
        tags: { en: ["living room", "linen", "modern"], ar: ["غرفة معيشة", "كتان", "حديث"] },
      },
      {
        id: "beta-chair",
        name: { en: "Beta Chair", ar: "كرسي بيتا" },
        categoryId: "seating",
        category: { en: "Seating", ar: "جلسة" },
        variants: [{ id: "standard", availability: "unknown" }],
        tags: { en: ["living room", "linen"], ar: ["غرفة معيشة", "كتان"] },
      },
      {
        id: "gamma-table",
        name: { en: "Gamma Table", ar: "طاولة غاما" },
        categoryId: "dining",
        category: { en: "Dining", ar: "طعام" },
        variants: [{ id: "standard", availability: "available" }],
        tags: { en: ["dining room", "solid wood"], ar: ["غرفة طعام", "خشب طبيعي"] },
      },
      {
        id: "delta-bed",
        name: { en: "Delta Bed", ar: "سرير دلتا" },
        categoryId: "bedroom",
        category: { en: "Bedroom", ar: "غرفة نوم" },
        variants: [
          { id: "full", availability: "unavailable" },
          { id: "queen", availability: "unknown" },
        ],
        tags: { en: ["bedroom", "solid wood"], ar: ["غرفة نوم", "خشب طبيعي"] },
      },
      {
        id: "epsilon-lamp",
        name: { en: "Epsilon Lamp", ar: "مصباح إبسيلون" },
        categoryId: "lighting",
        category: { en: "Lighting", ar: "إضاءة" },
        variants: [{ id: "standard", availability: "unavailable" }],
        tags: { en: ["living room", "linen"], ar: ["غرفة معيشة", "كتان"] },
      },
    ],
    collections: [
      {
        id: "living-edit",
        title: { en: "Living edit", ar: "مجموعة المعيشة" },
        description: { en: "A curated browsing group.", ar: "مجموعة تصفح منسقة." },
        memberIds: ["alpha-sofa", "beta-chair", "epsilon-lamp"],
        basis: [{ kind: "shared-tag", tag: { en: "living room", ar: "غرفة معيشة" } }],
      },
      {
        id: "wood-edit",
        title: { en: "Wood edit", ar: "مجموعة الخشب" },
        description: { en: "A curated browsing group.", ar: "مجموعة تصفح منسقة." },
        memberIds: ["gamma-table", "delta-bed"],
        basis: [{ kind: "shared-tag", tag: { en: "solid wood", ar: "خشب طبيعي" } }],
      },
      {
        id: "seating-edit",
        title: { en: "Seating edit", ar: "مجموعة الجلوس" },
        description: { en: "A curated browsing group.", ar: "مجموعة تصفح منسقة." },
        memberIds: ["alpha-sofa", "beta-chair"],
        basis: [{ kind: "shared-category", categoryId: "seating", label: { en: "Seating", ar: "جلسة" } }],
      },
      {
        id: "lamp-edit",
        title: { en: "Lamp edit", ar: "مجموعة المصابيح" },
        description: { en: "A curated browsing group.", ar: "مجموعة تصفح منسقة." },
        memberIds: ["epsilon-lamp"],
        basis: [{ kind: "shared-tag", tag: { en: "living room", ar: "غرفة معيشة" } }],
      },
    ],
  };
}

export function withAvailability(snapshot: CatalogueSnapshot, productId: string, availability: Availability): CatalogueSnapshot {
  return {
    ...snapshot,
    products: snapshot.products.map((product) => product.id === productId
      ? { ...product, variants: product.variants.map((variant) => ({ ...variant, availability })) }
      : product),
  };
}

export function emptySnapshot(): CatalogueSnapshot {
  return { products: [], collections: [] };
}
