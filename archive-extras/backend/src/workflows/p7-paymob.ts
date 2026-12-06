import type { P7PaymobEnvironment } from "./p7-config.js";

export type P7GatewayOutcome = "paid" | "failed" | "pending" | "expired" | "voided" | "refunded";

export interface P7PaymobCreateIntentionInput {
  readonly merchantReference: string;
  readonly amountPiastres: number;
  readonly currency: "EGP";
  readonly cardIntegrationId: number;
}

export interface P7PaymobCreateIntentionResult {
  readonly providerOrderId: string;
  readonly providerIntentionId: string;
  /** Safe hosted continuation received from the injected provider adapter. */
  readonly continuationUrl: string;
}

export interface P7PaymobInquiryInput {
  readonly merchantReference: string;
  readonly providerOrderId?: string;
}

export interface P7PaymobInquiryResult {
  readonly merchantReference: string;
  readonly providerOrderId: string;
  readonly providerIntentionId?: string;
  /** Inquiry is correlation/recovery evidence only, never payment-result authority. */
  readonly outcome: P7GatewayOutcome;
}

/** Provider boundary only. P7 intentionally ships no host, fetch, SDK, or credential implementation. */
export interface P7PaymobClient {
  createIntention(input: P7PaymobCreateIntentionInput): Promise<P7PaymobCreateIntentionResult>;
  inquire(input: P7PaymobInquiryInput): Promise<P7PaymobInquiryResult>;
}

/** Signals an ambiguous request outcome: no second provider create may be attempted. */
export class P7AmbiguousCreateError extends Error {
  public constructor() {
    super("P7 Paymob create result is ambiguous.");
    this.name = "P7AmbiguousCreateError";
  }
}

export interface P7PaymobTransactionCallback {
  readonly amountCents: number;
  readonly createdAt: string;
  readonly currency: string;
  readonly errorOccurred: boolean;
  readonly hasParentTransaction: boolean;
  readonly transactionId: string;
  readonly integrationId: number;
  readonly is3dSecure: boolean;
  readonly isAuth: boolean;
  readonly isCapture: boolean;
  readonly isRefunded: boolean;
  readonly isStandalonePayment: boolean;
  readonly isVoided: boolean;
  readonly providerOrderId: string;
  readonly merchantReference: string;
  readonly owner: string | null;
  readonly pending: boolean;
  /** Used only for canonical verification; never persisted or returned. */
  readonly sourceData: { readonly pan: string | null; readonly subType: string | null; readonly type: string | null };
  readonly success: boolean;
}

export interface P7VerifiedCallback {
  readonly callback: P7PaymobTransactionCallback;
  readonly outcome: P7GatewayOutcome;
  readonly payloadDigest: string;
}

/**
 * The default maps only fields in the current local transaction-fixture
 * contract. P0b must replace or confirm it against current provider fixtures
 * before an environment can enable callbacks, particularly for expiry events.
 */
export type P7PaymobOutcomeFixtureResolver = (callback: P7PaymobTransactionCallback) => P7GatewayOutcome;

export type P7CallbackVerification =
  | { readonly valid: true; readonly value: P7VerifiedCallback }
  | { readonly valid: false; readonly payloadDigest: string };

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}

function requireString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 512 ? value : undefined;
}

/** Provider identifiers can be JSON numbers in official callback examples. */
function requireScalarIdentifier(value: unknown): string | undefined {
  if (typeof value === "string") return value.length > 0 && value.length <= 512 ? value : undefined;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
}

function nullableScalarIdentifier(value: unknown): string | null | undefined {
  if (value === null) return null;
  return requireScalarIdentifier(value);
}

function nullableCanonicalScalar(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value === "string") return value.length <= 512 ? value : undefined;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
}

function requireBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function requireInteger(value: unknown, minimum = 0): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum ? value : undefined;
}

/** Strict local fixture parser for the documented transaction callback field family. */
export function parseP7PaymobTransactionCallback(value: unknown): P7PaymobTransactionCallback | undefined {
  const raw = asRecord(value);
  const order = raw === undefined ? undefined : asRecord(raw.order);
  const sourceData = raw === undefined ? undefined : asRecord(raw.source_data);
  if (
    raw === undefined || order === undefined || sourceData === undefined
    || !hasExactKeys(raw, [
      "amount_cents", "created_at", "currency", "error_occured", "has_parent_transaction", "id", "integration_id",
      "is_3d_secure", "is_auth", "is_capture", "is_refunded", "is_standalone_payment", "is_voided", "order", "owner",
      "pending", "source_data", "success",
    ])
    || !hasExactKeys(order, ["id", "merchant_order_id"])
    || !hasExactKeys(sourceData, ["pan", "sub_type", "type"])
  ) return undefined;
  const callback = {
    amountCents: requireInteger(raw.amount_cents),
    createdAt: requireString(raw.created_at),
    currency: requireString(raw.currency),
    errorOccurred: requireBoolean(raw.error_occured),
    hasParentTransaction: requireBoolean(raw.has_parent_transaction),
    transactionId: requireScalarIdentifier(raw.id),
    integrationId: requireInteger(raw.integration_id, 1),
    is3dSecure: requireBoolean(raw.is_3d_secure),
    isAuth: requireBoolean(raw.is_auth),
    isCapture: requireBoolean(raw.is_capture),
    isRefunded: requireBoolean(raw.is_refunded),
    isStandalonePayment: requireBoolean(raw.is_standalone_payment),
    isVoided: requireBoolean(raw.is_voided),
    providerOrderId: requireScalarIdentifier(order.id),
    merchantReference: requireString(order.merchant_order_id),
    owner: nullableScalarIdentifier(raw.owner),
    pending: requireBoolean(raw.pending),
    pan: nullableCanonicalScalar(sourceData.pan),
    subType: nullableCanonicalScalar(sourceData.sub_type),
    type: nullableCanonicalScalar(sourceData.type),
    success: requireBoolean(raw.success),
  };
  if (Object.values(callback).some((item) => item === undefined)) return undefined;
  return {
    amountCents: callback.amountCents!, createdAt: callback.createdAt!, currency: callback.currency!,
    errorOccurred: callback.errorOccurred!, hasParentTransaction: callback.hasParentTransaction!, transactionId: callback.transactionId!,
    integrationId: callback.integrationId!, is3dSecure: callback.is3dSecure!, isAuth: callback.isAuth!, isCapture: callback.isCapture!,
    isRefunded: callback.isRefunded!, isStandalonePayment: callback.isStandalonePayment!, isVoided: callback.isVoided!,
    providerOrderId: callback.providerOrderId!, merchantReference: callback.merchantReference!, owner: callback.owner!, pending: callback.pending!,
    sourceData: { pan: callback.pan!, subType: callback.subType!, type: callback.type! }, success: callback.success!,
  };
}

function scalar(value: string | number | boolean | null): string {
  if (value === null) return "";
  return typeof value === "boolean" ? (value ? "true" : "false") : String(value);
}

/**
 * Local fixture canonicalization for Paymob's documented SHA-512 transaction
 * field order. P0b requires replacement/confirmation with current official
 * sandbox fixtures before any callback route can be enabled.
 */
export function canonicalizeP7PaymobTransactionFixture(callback: P7PaymobTransactionCallback): string {
  return [
    callback.amountCents, callback.createdAt, callback.currency, callback.errorOccurred, callback.hasParentTransaction,
    callback.transactionId, callback.integrationId, callback.is3dSecure, callback.isAuth, callback.isCapture,
    callback.isRefunded, callback.isStandalonePayment, callback.isVoided, callback.providerOrderId, callback.owner,
    callback.pending, callback.sourceData.pan, callback.sourceData.subType, callback.sourceData.type, callback.success,
  ].map(scalar).join("");
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  let difference = 0;
  for (let index = 0; index < left.byteLength; index += 1) difference |= left[index]! ^ right[index]!;
  return difference === 0;
}

function hexBytes(value: string): Uint8Array | undefined {
  if (!/^[a-f0-9]{128}$/iu.test(value)) return undefined;
  const result = new Uint8Array(64);
  for (let index = 0; index < result.byteLength; index += 1) result[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return result;
}

export function paymobOutcome(callback: P7PaymobTransactionCallback): P7GatewayOutcome {
  if (callback.isRefunded) return "refunded";
  if (callback.isVoided) return "voided";
  if (callback.pending) return "pending";
  return callback.success && !callback.errorOccurred ? "paid" : "failed";
}

/** HMAC key is injected from a synthetic fixture only; no P7 secret source exists. */
export class P7PaymobCallbackVerifier {
  private readonly key: Promise<CryptoKey>;
  private readonly encoder = new TextEncoder();

  public constructor(
    keyMaterial: Uint8Array,
    public readonly environment: P7PaymobEnvironment,
    private readonly outcomeResolver: P7PaymobOutcomeFixtureResolver = paymobOutcome,
  ) {
    if (keyMaterial.byteLength < 32) throw new Error("P7 Paymob callback key material must be at least 32 bytes.");
    this.key = crypto.subtle.importKey("raw", asArrayBuffer(keyMaterial), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  }

  public async verify(payload: unknown, receivedHmac: string | undefined): Promise<P7CallbackVerification> {
    const callback = parseP7PaymobTransactionCallback(payload);
    const canonical = callback === undefined ? this.encoder.encode("invalid-p7-callback-shape") : this.encoder.encode(canonicalizeP7PaymobTransactionFixture(callback));
    const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", asArrayBuffer(canonical))));
    const received = receivedHmac === undefined ? undefined : hexBytes(receivedHmac);
    const expected = new Uint8Array(await crypto.subtle.sign("HMAC", await this.key, asArrayBuffer(canonical)));
    if (callback === undefined || received === undefined || !constantTimeEqual(expected, received)) return { valid: false, payloadDigest: digest };
    return { valid: true, value: { callback, outcome: this.outcomeResolver(callback), payloadDigest: digest } };
  }
}
