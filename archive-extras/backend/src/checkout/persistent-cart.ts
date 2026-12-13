/** Opt-in cooperative cart storage. Never customer/order/payment storage or a fallback for an unsafe writer. */
import { checkoutCartItems } from "./cart.js";
import { checkedCheckoutCartSnapshot, ReconciledCheckoutCart, RevisionedCheckoutCart, type RevisionedCartSnapshot } from "./cart-reconciliation.js";

export const CHECKOUT_CART_KEY = "rf-cart-v2";
const unavailable = () => new Error("The cart is unavailable. Close other checkout tabs and try again, or call +20 1222290290. Do not repeat an order or transfer.");
const MAX_CHARACTERS = 65536;

/** Each mutation acquires the same short native lock, re-reads, and commits once. No lock spans network IO. */
export class PersistentCheckoutCart {
  public readonly checkout: ReconciledCheckoutCart;
  private writing = false;
  private constructor(private readonly window: Window) {
    this.checkout = new ReconciledCheckoutCart({
      snapshot: () => this.snapshot(),
      compareExchange: (revision, lines) => {
        if (!this.writing) throw unavailable();
        const current = this.snapshot(); if (current.revision !== revision) return false;
        const cart = RevisionedCheckoutCart.restore(current); cart.replace(lines); this.write(cart.snapshot()); return true;
      },
    }, (update) => this.exclusive(update));
  }
  /** Seed only missing storage, once, inside the lock. Caller owns any legacy catalogue/index migration. */
  public static async open(window: Window, seed: () => unknown = () => []): Promise<PersistentCheckoutCart> {
    try {
      if (!window.isSecureContext || typeof window.navigator.locks?.request !== "function") throw unavailable();
      const cart = new PersistentCheckoutCart(window);
      await cart.exclusive(() => {
        if (window.localStorage.getItem(CHECKOUT_CART_KEY) === null) cart.write(new RevisionedCheckoutCart(seed()).snapshot());
        else cart.snapshot();
      });
      return cart;
    } catch { throw unavailable(); }
  }
  public snapshot(): RevisionedCartSnapshot {
    try {
      const raw = this.window.localStorage.getItem(CHECKOUT_CART_KEY);
      if (raw === null || raw.length > MAX_CHARACTERS) throw unavailable();
      const value = JSON.parse(raw) as Record<string, unknown>;
      if (value === null || typeof value !== "object" || Object.keys(value).sort().join(",") !== "lines,revision,version" || value.version !== 1 || !Array.isArray(value.lines)
        || value.lines.some((line: unknown) => line === null || typeof line !== "object" || Object.keys(line).sort().join(",") !== "incarnation,productId,q,removed,variantId")) throw unavailable();
      return checkedCheckoutCartSnapshot(value as unknown as RevisionedCartSnapshot);
    } catch { throw unavailable(); }
  }
  private write(input: RevisionedCartSnapshot): void {
    if (!this.writing) throw unavailable();
    const state = checkedCheckoutCartSnapshot(input);
    this.window.localStorage.setItem(CHECKOUT_CART_KEY, JSON.stringify({ version: 1, ...state }));
  }
  private async exclusive<T>(update: () => T): Promise<T> {
    try {
      return await this.window.navigator.locks.request(CHECKOUT_CART_KEY, { mode: "exclusive", signal: AbortSignal.timeout(2000) }, () => {
        this.writing = true;
        try { return update(); } finally { this.writing = false; }
      });
    } catch { throw unavailable(); }
  }
  /** Relative identity mutation, not a stale UI index or replacement of a previously read array. */
  public async change(productId: string, variantId: string, delta: number): Promise<void> {
    try {
      if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 20) throw unavailable();
      checkoutCartItems([{ productId, variantId, q: 1 }]);
      await this.exclusive(() => {
        const cart = RevisionedCheckoutCart.restore(this.snapshot()); const lines = cart.snapshot().lines;
        const index = lines.findIndex((line) => line.productId === productId && line.variantId === variantId);
        const quantity = Math.min(20, Math.max(0, (lines[index]?.q ?? 0) + delta));
        if (index < 0 && quantity === 0) return;
        const next = lines.filter((_, i) => i !== index).map(({ productId, variantId, q }) => ({ productId, variantId, q }));
        if (quantity > 0) next.push({ productId, variantId, q: quantity });
        cart.replace(next); this.write(cart.snapshot());
      });
    } catch { throw unavailable(); }
  }
}
