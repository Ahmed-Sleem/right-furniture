/** Cart-only memory bookkeeping. No prices, catalogue migration, storage, receipt token or payment authority. */
import { checkoutCartItems, type CheckoutCartSource, type CheckoutCartUpdate } from "./cart.js";
import { sameP5CartLines } from "../workflows/p5-quote-token.js";
import type { P5CartLineInput } from "../workflows/p5-validation.js";

type Item = { readonly productId: string; readonly variantId: string; readonly q: number };
export interface RevisionedCartLine extends Item { readonly incarnation: string; readonly removed: number }
export interface RevisionedCartSnapshot { readonly revision: number; readonly lines: readonly RevisionedCartLine[] }
export interface CheckoutCartPort {
  snapshot(): RevisionedCartSnapshot;
  compareExchange(revision: number, items: readonly Item[]): boolean;
}
const invalid = () => new Error("Review the cart before checkout.");
function items(input: unknown): Item[] {
  if (Array.isArray(input) && input.length === 0) return [];
  return checkoutCartItems(input).map((line) => ({ productId: line.productId, variantId: line.variantId, q: line.quantity }));
}
const key = (line: Item) => `${line.productId}\u0000${line.variantId}`;
export function checkedCheckoutCartSnapshot(current: RevisionedCartSnapshot): RevisionedCartSnapshot {
  if (current === null || typeof current !== "object" || !Number.isSafeInteger(current.revision) || current.revision < 0 || !Array.isArray(current.lines)) throw invalid();
  const canonical = items(current.lines); const byKey = new Map(current.lines.map((line) => [key(line), line]));
  const generations = new Set<string>();
  const lines = canonical.map((line) => {
    const stored = byKey.get(key(line))!;
    if (typeof stored.incarnation !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(stored.incarnation) || generations.has(stored.incarnation)
      || !Number.isSafeInteger(stored.removed) || stored.removed < 0) throw invalid();
    generations.add(stored.incarnation);
    return Object.freeze({ ...line, incarnation: stored.incarnation, removed: stored.removed });
  });
  return Object.freeze({ revision: current.revision, lines: Object.freeze(lines) });
}

/** All mutations on this memory cart have one synchronous revision owner; not a cross-tab storage CAS. */
export class RevisionedCheckoutCart implements CheckoutCartPort {
  private revision = 0;
  private lines: readonly RevisionedCartLine[] = [];
  public constructor(initial: unknown) { this.replace(initial); }
  public static restore(input: RevisionedCartSnapshot): RevisionedCheckoutCart {
    const state = checkedCheckoutCartSnapshot(input); const cart = new RevisionedCheckoutCart([]);
    cart.revision = state.revision; cart.lines = state.lines; return cart;
  }
  public snapshot(): RevisionedCartSnapshot { return { revision: this.revision, lines: this.lines.map((line) => ({ ...line })) }; }
  public replace(input: unknown): void {
    const canonical = items(input); const old = new Map(this.lines.map((line) => [key(line), line]));
    if (this.revision >= Number.MAX_SAFE_INTEGER) throw invalid();
    const next = canonical.map((line) => {
      const previous = old.get(key(line));
      const removed = (previous?.removed ?? 0) + Math.max(0, (previous?.q ?? 0) - line.q);
      if (!Number.isSafeInteger(removed)) throw invalid();
      return { ...line, incarnation: previous?.incarnation ?? crypto.randomUUID(), removed };
    });
    this.lines = next; this.revision++;
  }
  public compareExchange(revision: number, input: readonly Item[]): boolean {
    if (revision !== this.revision) return false;
    this.replace(input); return true;
  }
}

/** One quoted purchase, at most one accepted debit. Conflict exhaustion keeps the cart; it never retries a payment. */
export class ReconciledCheckoutCart implements CheckoutCartSource {
  private captured: RevisionedCartSnapshot | undefined;
  private acceptedOnce = false;
  public constructor(private readonly port: CheckoutCartPort, private readonly withExclusiveUpdate?: (update: () => CheckoutCartUpdate) => Promise<CheckoutCartUpdate>) {}
  public read(): unknown { return checkedCheckoutCartSnapshot(this.port.snapshot()).lines; }
  public capture(): unknown {
    if (this.acceptedOnce) throw invalid();
    this.captured = checkedCheckoutCartSnapshot(this.port.snapshot()); return this.captured.lines;
  }
  public unchanged(): boolean {
    const current = checkedCheckoutCartSnapshot(this.port.snapshot()); const before = this.captured;
    return before !== undefined && current.revision === before.revision && current.lines.length === before.lines.length
      && current.lines.every((line, i) => { const original = before.lines[i]!; return key(line) === key(original) && line.q === original.q && line.incarnation === original.incarnation && line.removed === original.removed; });
  }
  public accepted(purchased: readonly P5CartLineInput[]): CheckoutCartUpdate | Promise<CheckoutCartUpdate> {
    if (this.acceptedOnce) return "retained";
    this.acceptedOnce = true;
    const original = this.captured; this.captured = undefined;
    if (this.withExclusiveUpdate !== undefined) {
      try { return this.withExclusiveUpdate(() => this.debit(original, purchased)).catch(() => "retained"); } catch { return "retained"; }
    }
    return this.debit(original, purchased);
  }
  private debit(original: RevisionedCartSnapshot | undefined, purchased: readonly P5CartLineInput[]): CheckoutCartUpdate {
    try {
      if (original === undefined || original.lines.length === 0 || !sameP5CartLines(checkoutCartItems(original.lines), purchased)) return "retained";
      const baseline = new Map(original.lines.map((line) => [key(line), line]));
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = checkedCheckoutCartSnapshot(this.port.snapshot());
        if (current.revision < original.revision) return "retained";
        const next: Item[] = [];
        for (const line of current.lines) {
          const before = baseline.get(key(line)); let quantity = line.q;
          if (before !== undefined && line.incarnation === before.incarnation) {
            if (line.removed < before.removed) return "retained";
            const surviving = Math.max(0, before.q - (line.removed - before.removed));
            quantity -= Math.min(line.q, before.q, surviving);
          }
          if (quantity > 0) next.push({ productId: line.productId, variantId: line.variantId, q: quantity });
        }
        if (this.port.compareExchange(current.revision, next)) return "updated";
      }
    } catch { /* Bookkeeping failure is not payment failure; keep truthful accepted receipt and manual cart guidance. */ }
    return "retained";
  }
}
