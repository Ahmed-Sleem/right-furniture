import { generateL4TransferCode } from "../../workflows/l4-transfer-code.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const ISO_MILLISECONDS_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

function randomHex(length: number): string {
  return [...crypto.getRandomValues(new Uint8Array(length))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Native opaque UUIDv7 identity; no caller-selected identity is trusted. */
export function newUuid(now: number = Date.now()): string {
  // UUIDv7 carries a 48-bit millisecond timestamp; never wrap a larger clock value.
  if (!Number.isSafeInteger(now) || now < 0 || now > 0xffffffffffff) {
    throw new D1DomainError("service_unavailable");
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let timestamp = BigInt(now);
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & 0xffn);
    timestamp >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function requireUuid(value: string): string {
  if (typeof value !== "string" || value.length !== 36 || !UUID_PATTERN.test(value)) {
    throw new D1DomainError("invalid_submission");
  }
  return value.toLowerCase();
}

export function newPublicReference(kind: "order" | "consultation" | "card"): string {
  const prefix = kind === "order" ? "RF-ORDER-" : kind === "consultation" ? "RF-CALL-" : "RF-CARD-";
  return `${prefix}${randomHex(10).toUpperCase()}`;
}

export function newTransferCode(): string {
  return generateL4TransferCode();
}

export function newObjectKey(): string {
  return `proof/${randomHex(32)}`;
}

export function iso(milliseconds: number): string {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) throw new D1DomainError("service_unavailable");
  try {
    const value = new Date(milliseconds).toISOString();
    if (!ISO_MILLISECONDS_PATTERN.test(value)) throw new D1DomainError("service_unavailable");
    return value;
  } catch {
    throw new D1DomainError("service_unavailable");
  }
}

export function dateMilliseconds(value: Date, label = "timestamp"): number {
  if (!(value instanceof Date)) throw new D1DomainError("invalid_submission");
  const milliseconds = value.getTime();
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 || Number.isNaN(milliseconds)) {
    throw new D1DomainError("invalid_submission");
  }
  try {
    const serialized = new Date(milliseconds).toISOString();
    if (!ISO_MILLISECONDS_PATTERN.test(serialized)) throw new D1DomainError("invalid_submission");
  } catch {
    throw new D1DomainError("invalid_submission");
  }
  void label;
  return milliseconds;
}

export function epoch(value: string): number {
  if (typeof value !== "string" || !ISO_MILLISECONDS_PATTERN.test(value)) throw new D1DomainError("invalid_submission");
  const milliseconds = new Date(value).getTime();
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 || new Date(milliseconds).toISOString() !== value) {
    throw new D1DomainError("invalid_submission");
  }
  return milliseconds;
}

export function safeInteger(value: unknown, label = "integer"): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new D1DomainError("service_unavailable");
  }
  void label;
  return value;
}

interface Cursor {
  readonly at: number;
  readonly id: string;
}

export function encodeCursor(cursor: Cursor): string {
  if (!Number.isSafeInteger(cursor.at) || cursor.at < 0) throw new D1DomainError("service_unavailable");
  return btoa(JSON.stringify({ at: cursor.at, id: cursor.id }))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function decodeCursor(value: string | undefined): Cursor | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new D1DomainError("invalid_submission");
  if (value.length < 1 || value.length > 2048) throw new D1DomainError("invalid_submission");
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const parsed = JSON.parse(atob(padded)) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid cursor");
    const candidate = parsed as { at?: unknown; id?: unknown };
    if (Object.keys(candidate).length !== 2 || typeof candidate.at !== "number"
      || !Number.isSafeInteger(candidate.at) || candidate.at < 0
      || typeof candidate.id !== "string" || !UUID_PATTERN.test(candidate.id)) throw new Error("invalid cursor");
    const cursor = { at: candidate.at, id: candidate.id.toLowerCase() };
    // Reject non-canonical cursors rather than accepting alternate encodings.
    if (encodeCursor(cursor) !== value) throw new Error("invalid cursor");
    return cursor;
  } catch {
    throw new D1DomainError("invalid_submission");
  }
}

export function unavailable(): D1ServiceUnavailableError {
  return new D1ServiceUnavailableError();
}
