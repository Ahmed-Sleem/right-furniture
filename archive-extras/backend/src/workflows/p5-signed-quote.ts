/** Real stateless server quote capability. No price/payment authority, customer claims, persistence or default key. */
import { SignJWT, jwtVerify, base64url } from "jose";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "./p5-config.js";
import { parseP5CartLines, type P5CartLineInput } from "./p5-validation.js";
import type { P5QuoteTokenService, P5VerifiedQuote } from "./p5-quote-token.js";

const ISSUER = "right-furniture:checkout-quote:v1";
const TYPE = "rf-quote+jwt";
const unavailable = () => new Error("Quote verification is unavailable.");
const encoder = new TextEncoder();
function items(input: readonly P5CartLineInput[]): readonly P5CartLineInput[] {
  return Object.freeze(parseP5CartLines(input.map((line) => ({ product_id: line.productId, variant_id: line.variantId, quantity: line.quantity }))).map((line) => Object.freeze(line)));
}
async function digest(lines: readonly P5CartLineInput[]): Promise<string> {
  const value = JSON.stringify(lines.map((line) => [line.productId, line.variantId, line.quantity]));
  return base64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

export class SignedP5QuoteTokens implements P5QuoteTokenService {
  private readonly key: Uint8Array<ArrayBuffer>;
  private readonly origin: string;
  private readonly version: string;
  private readonly maxTtl: number;
  private readonly now: () => number;
  public constructor(key: Uint8Array, configuration: P5WorkflowConfigInput, options: { readonly now?: () => number } = {}) {
    try {
      if (!(key instanceof Uint8Array) || key.byteLength < 32 || key.byteLength > 64) throw unavailable();
      const config = validateP5WorkflowConfig(configuration);
      this.key = new Uint8Array(key); this.origin = config.expectedPublicOrigin; this.version = config.catalog.version; this.maxTtl = config.quoteTtlSeconds;
      this.now = options.now ?? Date.now; if (typeof this.now !== "function") throw unavailable();
    } catch { throw unavailable(); }
  }
  private time(): number {
    const value = this.now(); if (!Number.isSafeInteger(value) || value < 0 || !Number.isFinite(new Date(value).getTime())) throw unavailable(); return value;
  }
  public async issue(quote: P5VerifiedQuote): Promise<string> {
    try {
      const now = this.time(); const expires = parseStrictExplicitOffsetTimestamp(quote.expiresAt)?.getTime();
      if (quote.catalogVersion !== this.version || expires === undefined || expires <= now || expires > now + this.maxTtl * 1000) throw unavailable();
      const hash = await digest(items(quote.items));
      const jwt = await new SignJWT({ cv: this.version, cart: hash, e: new Date(expires).toISOString() })
        .setProtectedHeader({ alg: "HS256", typ: TYPE }).setIssuer(ISSUER).setAudience(this.origin)
        .setIssuedAt(Math.floor(now / 1000)).setExpirationTime(Math.ceil(expires / 1000)).sign(this.key);
      const token = base64url.encode(jwt); if (token.length > 2048) throw unavailable(); return token;
    } catch { throw unavailable(); }
  }
  /** Submitted items are untrusted context, not verified claims until their canonical digest matches. */
  public async verify(token: string, submittedItems: readonly P5CartLineInput[]): Promise<P5VerifiedQuote | undefined> {
    try {
      if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,2048}$/u.test(token)) return undefined;
      const bytes = base64url.decode(token); if (base64url.encode(bytes) !== token) return undefined;
      const jwt = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (base64url.encode(jwt) !== token) return undefined;
      const parts = jwt.split(".");
      if (parts.length !== 3 || parts.some((part) => !part || base64url.encode(base64url.decode(part)) !== part)) return undefined;
      const { payload, protectedHeader } = await jwtVerify(jwt, this.key, {
        algorithms: ["HS256"], typ: TYPE, issuer: ISSUER, audience: this.origin,
        maxTokenAge: this.maxTtl + 1, clockTolerance: 0, currentDate: new Date(this.time()),
      });
      const now = this.time(); const expires = typeof payload.e === "string" ? parseStrictExplicitOffsetTimestamp(payload.e)?.getTime() : undefined;
      if (protectedHeader.alg !== "HS256" || protectedHeader.typ !== TYPE
        || Object.keys(protectedHeader).sort().join(",") !== "alg,typ" || Object.keys(payload).sort().join(",") !== "aud,cart,cv,e,exp,iat,iss"
        || payload.aud !== this.origin || payload.iss !== ISSUER || payload.cv !== this.version || typeof payload.cart !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(payload.cart)
        || !Number.isSafeInteger(payload.iat) || payload.iat! < 0 || payload.iat! > Math.floor(now / 1000)
        || expires === undefined || expires <= now || payload.exp !== Math.ceil(expires / 1000)
        || expires - payload.iat! * 1000 > this.maxTtl * 1000 + 999) return undefined;
      const current = items(submittedItems); if (await digest(current) !== payload.cart) return undefined;
      return Object.freeze({ catalogVersion: this.version, items: current, expiresAt: new Date(expires).toISOString() });
    } catch { return undefined; }
  }
}
