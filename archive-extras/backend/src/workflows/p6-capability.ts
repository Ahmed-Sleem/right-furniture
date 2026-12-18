/**
 * Local/manual-proof capability primitive. The signing key is injected by a
 * future configured runtime; this module deliberately provides no secret,
 * environment lookup, or browser-storage credential path.
 */
import { isP6OrderReference } from "./p6-reference.js";

export interface P6ProofCapabilityClaims {
  readonly attemptId: string;
  readonly orderReference: string;
  readonly capabilityVersion: number;
  readonly expiresAt: string;
}

export type P6ProofCapabilityVerification =
  | { readonly kind: "valid"; readonly claims: P6ProofCapabilityClaims }
  | { readonly kind: "invalid" }
  | { readonly kind: "expired" };

export interface P6ProofCapabilityOptions {
  readonly now?: () => number;
  readonly ttlSeconds?: number;
}

const VERSION = "rfp1";
import { P6_CAPABILITY_MAX_TTL_SECONDS as MAX_TTL_SECONDS } from "./p6-capability-contract.js";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeBase64Url(value: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]+$/u.test(value) || value.length > 2048) return undefined;
  try {
    const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "="));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return undefined;
  }
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  let different = 0;
  for (let index = 0; index < left.byteLength; index += 1) different |= left[index]! ^ right[index]!;
  return different === 0;
}

function parsedClaims(bytes: Uint8Array): P6ProofCapabilityClaims | undefined {
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    if (
      Object.keys(value).length !== 4
      || typeof value.a !== "string"
      || typeof value.r !== "string"
      || typeof value.v !== "number"
      || typeof value.e !== "string"
      || !UUID_PATTERN.test(value.a)
      || !isP6OrderReference(value.r)
      || !Number.isSafeInteger(value.v)
      || value.v < 1
      || Number.isNaN(new Date(value.e).getTime())
      || new Date(value.e).toISOString() !== value.e
    ) return undefined;
    return { attemptId: value.a.toLowerCase(), orderReference: value.r, capabilityVersion: value.v, expiresAt: value.e };
  } catch {
    return undefined;
  }
}

/** HMAC capabilities are opaque, self-contained, 24-hour maximum, and never persisted raw. */
export class P6ProofCapabilityService {
  private readonly now: () => number;
  private readonly ttlSeconds: number;
  private readonly encoder = new TextEncoder();
  private readonly key: Promise<CryptoKey>;

  public constructor(keyMaterial: Uint8Array, options: P6ProofCapabilityOptions = {}) {
    if (keyMaterial.byteLength < 32) throw new Error("P6 proof capability key material must be at least 32 bytes.");
    this.now = options.now ?? Date.now;
    this.ttlSeconds = options.ttlSeconds ?? MAX_TTL_SECONDS;
    if (!Number.isSafeInteger(this.ttlSeconds) || this.ttlSeconds < 1 || this.ttlSeconds > MAX_TTL_SECONDS) {
      throw new Error("P6 proof capability TTL must be from one second through 24 hours.");
    }
    this.key = crypto.subtle.importKey("raw", asArrayBuffer(keyMaterial), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  }

  public expiresAt(): string {
    return new Date(this.now() + this.ttlSeconds * 1000).toISOString();
  }

  public async issue(input: Omit<P6ProofCapabilityClaims, "expiresAt"> & { readonly expiresAt?: string }): Promise<{ readonly capability: string; readonly expiresAt: string }> {
    if (!UUID_PATTERN.test(input.attemptId) || !isP6OrderReference(input.orderReference) || !Number.isSafeInteger(input.capabilityVersion) || input.capabilityVersion < 1) {
      throw new Error("P6 proof capability claims are malformed.");
    }
    const expiresAt = input.expiresAt ?? this.expiresAt();
    const expiration = new Date(expiresAt).getTime();
    if (Number.isNaN(expiration) || new Date(expiresAt).toISOString() !== expiresAt || expiration <= this.now() || expiration > this.now() + this.ttlSeconds * 1000) {
      throw new Error("P6 proof capability expiration is outside its bounded lifetime.");
    }
    const payload = this.encoder.encode(JSON.stringify({ a: input.attemptId.toLowerCase(), r: input.orderReference, v: input.capabilityVersion, e: expiresAt }));
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await this.key, asArrayBuffer(payload)));
    return { capability: `${VERSION}.${encodeBase64Url(payload)}.${encodeBase64Url(signature)}`, expiresAt };
  }

  public async verify(capability: string, expected?: { readonly attemptId?: string; readonly orderReference?: string }): Promise<P6ProofCapabilityVerification> {
    const parts = capability.split(".");
    if (parts.length !== 3 || parts[0] !== VERSION || parts[1] === undefined || parts[2] === undefined || capability.length > 4096) return { kind: "invalid" };
    const payload = decodeBase64Url(parts[1]);
    const signature = decodeBase64Url(parts[2]);
    if (payload === undefined || signature === undefined || signature.byteLength !== 32) return { kind: "invalid" };
    const expectedSignature = new Uint8Array(await crypto.subtle.sign("HMAC", await this.key, asArrayBuffer(payload)));
    const claims = parsedClaims(payload);
    if (!equalBytes(signature, expectedSignature) || claims === undefined) return { kind: "invalid" };
    if (
      (expected?.attemptId !== undefined && claims.attemptId !== expected.attemptId.toLowerCase())
      || (expected?.orderReference !== undefined && claims.orderReference !== expected.orderReference)
    ) return { kind: "invalid" };
    if (new Date(claims.expiresAt).getTime() <= this.now()) return { kind: "expired" };
    return { kind: "valid", claims };
  }
}
