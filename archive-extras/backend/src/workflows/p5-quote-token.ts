import type { P5CartLineInput } from "./p5-validation.js";

export interface P5VerifiedQuote {
  readonly catalogVersion: string;
  readonly items: readonly P5CartLineInput[];
  readonly expiresAt: string;
}

/**
 * A quote capability is deliberately injected. Local tests use a synthetic
 * implementation; a later P0b deployment must provide a reviewed server-side
 * signing/verification binding. No signing key or production binding lives in
 * source code.
 */
export interface P5QuoteTokenService {
  issue(quote: P5VerifiedQuote): Promise<string>;
  verify(token: string): Promise<P5VerifiedQuote | undefined>;
}

export function sameP5CartLines(left: readonly P5CartLineInput[], right: readonly P5CartLineInput[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((line, index) => {
    const candidate = right[index];
    return candidate !== undefined
      && line.productId === candidate.productId
      && line.variantId === candidate.variantId
      && line.quantity === candidate.quantity;
  });
}
