import type { P5CartLineInput } from "./p5-validation.js";

export interface P5VerifiedQuote {
  readonly catalogVersion: string;
  readonly items: readonly P5CartLineInput[];
  readonly expiresAt: string;
}

/**
 * A quote capability is deliberately injected. The real SignedP5QuoteTokens
 * binds a digest to submitted cart context; tiny isolated tests may use a fake.
 * Final runtime wiring must supply its independent secret binding, never source
 * defaults. The repository remains authoritative for prices and expiry.
 */
export interface P5QuoteTokenService {
  issue(quote: P5VerifiedQuote): Promise<string>;
  verify(token: string, submittedItems: readonly P5CartLineInput[]): Promise<P5VerifiedQuote | undefined>;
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
