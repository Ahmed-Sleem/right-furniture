import * as z from "zod";

import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
import { validateInput } from "../validation.js";

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/u;
const HTML_DELIMITER_PATTERN = /[<>]/u;
const EGYPTIAN_MOBILE_PATTERN = /^20(?:10|11|12|15)[0-9]{8}$/;
const EGYPTIAN_LOCAL_MOBILE_PATTERN = /^0(?:10|11|12|15)[0-9]{8}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const PRODUCT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export class P4ValidationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "P4ValidationError";
  }
}

/** Shared strict text primitive for workflow-owned customer/staff fields. */
export function normalizeBoundedPlainText(value: string, minimum: number, maximum: number, label: string): string {
  const normalized = value.normalize("NFC").trim();
  if (
    normalized.length < minimum
    || normalized.length > maximum
    || CONTROL_CHARACTER_PATTERN.test(normalized)
    || HTML_DELIMITER_PATTERN.test(normalized)
  ) {
    throw new P4ValidationError(`P4 ${label} is not valid plain text.`);
  }
  return normalized;
}

/** Normalizes only the documented local/+20/20 Egyptian mobile forms. */
export function normalizeEgyptianMobile(value: string): string {
  const normalized = value.normalize("NFC").trim().replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660));
  if (!/^[+0-9 -]+$/u.test(normalized)) {
    throw new P4ValidationError("P4 mobile must use a supported Egyptian mobile form.");
  }
  const compact = normalized.replaceAll(" ", "").replaceAll("-", "");
  const hasInternationalPrefix = compact.startsWith("+");
  const digits = hasInternationalPrefix ? compact.slice(1) : compact;
  if (hasInternationalPrefix && compact.slice(1).includes("+")) {
    throw new P4ValidationError("P4 mobile must use a supported Egyptian mobile form.");
  }
  if (!hasInternationalPrefix && EGYPTIAN_LOCAL_MOBILE_PATTERN.test(digits)) {
    return `+20${digits.slice(1)}`;
  }
  if (EGYPTIAN_MOBILE_PATTERN.test(digits)) {
    return `+${digits}`;
  }
  throw new P4ValidationError("P4 mobile must use a supported Egyptian mobile form.");
}

export function requireIdempotencyKey(value: string | null | undefined): string {
  if (value === null || value === undefined || !IDEMPOTENCY_KEY_PATTERN.test(value)) {
    throw new P4ValidationError("P4 request requires a bounded high-entropy idempotency key.");
  }
  return value;
}

export function requireUuid(value: string, label: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new P4ValidationError(`P4 ${label} must be an opaque UUID.`);
  }
  return value.toLowerCase();
}

export interface P4ConsultationSubmission {
  readonly name: string;
  readonly primaryMobile: string;
  readonly source: "custom_spaces" | "product_page";
  readonly productId?: string;
}

const publicConsultationSchema = z.object({
  name: z.string(),
  primary_mobile: z.string(),
  source: z.enum(["custom_spaces", "product_page"]),
  product_id: z.string().regex(PRODUCT_ID_PATTERN).optional(),
  turnstile_token: z.string().min(20).max(2048),
}).strict();

export function parsePublicConsultationSubmission(input: unknown): P4ConsultationSubmission & { readonly turnstileToken: string } {
  const parsed = validateInput(publicConsultationSchema, input);
  return {
    name: normalizeBoundedPlainText(parsed.name, 2, 120, "consultation name"),
    primaryMobile: normalizeEgyptianMobile(parsed.primary_mobile),
    source: parsed.source,
    ...(parsed.product_id === undefined ? {} : { productId: parsed.product_id }),
    turnstileToken: parsed.turnstile_token,
  };
}

export interface P4SubscriberSubmission {
  readonly primaryMobile: string;
  readonly source: string;
  readonly displayedCopyVersion: string;
}

const publicSubscriberSchema = z.object({
  primary_mobile: z.string(),
  source: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  displayed_copy_version: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  turnstile_token: z.string().min(20).max(2048),
}).strict();

export function parsePublicSubscriberSubmission(input: unknown): P4SubscriberSubmission & { readonly turnstileToken: string } {
  const parsed = validateInput(publicSubscriberSchema, input);
  return {
    primaryMobile: normalizeEgyptianMobile(parsed.primary_mobile),
    source: parsed.source,
    displayedCopyVersion: parsed.displayed_copy_version,
    turnstileToken: parsed.turnstile_token,
  };
}

const expectedRevisionSchema = z.object({
  expected_revision: z.number().int().min(0),
  note: z.string().optional(),
}).strict();

export function parseExpectedRevisionAndOptionalNote(input: unknown): { readonly expectedRevision: number; readonly note?: string } {
  const parsed = validateInput(expectedRevisionSchema, input);
  return {
    expectedRevision: parsed.expected_revision,
    ...(parsed.note === undefined ? {} : { note: normalizeBoundedPlainText(parsed.note, 1, 1000, "staff note") }),
  };
}

const followUpSchema = z.object({
  expected_revision: z.number().int().min(0),
  follow_up_at: z.string().min(20).max(64),
  note: z.string().optional(),
}).strict();

export function parseFollowUp(input: unknown, now: number): {
  readonly expectedRevision: number;
  readonly followUpAt: Date;
  readonly note?: string;
} {
  const parsed = validateInput(followUpSchema, input);
  return {
    expectedRevision: parsed.expected_revision,
    followUpAt: parseFutureOffsetTimestamp(parsed.follow_up_at, now, "follow-up time"),
    ...(parsed.note === undefined ? {} : { note: normalizeBoundedPlainText(parsed.note, 1, 1000, "staff note") }),
  };
}

const appointmentSchema = z.object({
  expected_revision: z.number().int().min(0),
  starts_at: z.string().min(20).max(64),
  ends_at: z.string().min(20).max(64).optional(),
  time_zone: z.literal("Africa/Cairo"),
  note: z.string().optional(),
}).strict();

function parseFutureOffsetTimestamp(value: string, now: number, label: string): Date {
  const timestamp = parseStrictExplicitOffsetTimestamp(value);
  if (timestamp === undefined || timestamp.getTime() <= now) {
    throw new P4ValidationError(`P4 ${label} must be a valid future instant with an explicit UTC offset.`);
  }
  return timestamp;
}

export function parseAppointment(input: unknown, now: number): {
  readonly expectedRevision: number;
  readonly startsAt: Date;
  readonly endsAt?: Date;
  readonly note?: string;
} {
  const parsed = validateInput(appointmentSchema, input);
  const startsAt = parseFutureOffsetTimestamp(parsed.starts_at, now, "appointment start");
  const endsAt = parsed.ends_at === undefined
    ? undefined
    : parseFutureOffsetTimestamp(parsed.ends_at, now, "appointment end");
  if (endsAt !== undefined && endsAt.getTime() <= startsAt.getTime()) {
    throw new P4ValidationError("P4 appointment end must be after its start.");
  }
  return {
    expectedRevision: parsed.expected_revision,
    startsAt,
    ...(endsAt === undefined ? {} : { endsAt }),
    ...(parsed.note === undefined ? {} : { note: normalizeBoundedPlainText(parsed.note, 1, 1000, "staff note") }),
  };
}

const closeSchema = z.object({
  expected_revision: z.number().int().min(0),
  outcome: z.enum(["won", "lost"]),
  note: z.string().optional(),
}).strict();

export function parseClose(input: unknown): {
  readonly expectedRevision: number;
  readonly outcome: "won" | "lost";
  readonly note?: string;
} {
  const parsed = validateInput(closeSchema, input);
  return {
    expectedRevision: parsed.expected_revision,
    outcome: parsed.outcome,
    ...(parsed.note === undefined ? {} : { note: normalizeBoundedPlainText(parsed.note, 1, 1000, "staff note") }),
  };
}

export function parseSubscriberQuery(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  const digits = value.normalize("NFC").replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660)).replace(/[^0-9]/gu, "");
  if (digits.length < 3 || digits.length > 12) {
    throw new P4ValidationError("P4 subscriber search must contain three through twelve digits.");
  }
  return digits;
}

export function parseBoundedLimit(value: string | undefined, fallback: number, maximum: number): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new P4ValidationError(`P4 limit must be an integer from 1 through ${maximum}.`);
  }
  return parsed;
}

/** Shared byte-bounded reader. Strict framing is opt-in for new credential-bearing JSON seams. */
export async function readBoundedJsonBody(request: Request, maximumBytes: number,
  options: { readonly signal?: AbortSignal; readonly strict?: boolean } = {}): Promise<unknown> {
  const { signal, strict = false } = options;
  signal?.throwIfAborted();
  if (strict && (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get("Content-Type") ?? "")
    || (request.headers.has("Content-Encoding") && request.headers.get("Content-Encoding") !== "identity"))) {
    throw new P4ValidationError("Unsupported JSON framing.");
  }
  const lengthHeader = request.headers.get("Content-Length");
  if (lengthHeader !== null) {
    const length = Number(lengthHeader);
    if ((strict && !/^\d{1,10}$/u.test(lengthHeader)) || !Number.isSafeInteger(length) || length < 0 || length > maximumBytes) {
      throw new P4ValidationError("P4 JSON body exceeds its configured limit.");
    }
  }
  const body = request.body;
  if (body === null) throw new P4ValidationError("P4 request body is required.");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0; let finished = false;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) throw new P4ValidationError("P4 JSON body exceeds its configured limit.");
      chunks.push(value);
    }
    if (strict && lengthHeader !== null && Number(lengthHeader) !== size) throw new P4ValidationError("JSON length mismatch.");
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: strict }).decode(bytes)); }
    catch { throw new P4ValidationError("P4 request body must contain JSON."); }
    finished = true;
    return parsed;
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (!finished) cancel();
    reader.releaseLock();
  }
}

export function parseExportDay(value: string | undefined, label: string): Date {
  if (value === undefined || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw new P4ValidationError(`P4 ${label} must be an ISO calendar date.`);
  }
  const timestamp = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(timestamp.getTime()) || timestamp.toISOString().slice(0, 10) !== value) {
    throw new P4ValidationError(`P4 ${label} must be an ISO calendar date.`);
  }
  return timestamp;
}
