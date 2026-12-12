import * as z from "zod";

import { validateInput } from "../validation.js";
import {
  P4ValidationError,
  normalizeBoundedPlainText,
  normalizeEgyptianMobile,
  requireUuid,
} from "./p4-validation.js";

const SAFE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const QUOTE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,2048}$/;

export interface P5CartLineInput {
  readonly productId: string;
  readonly variantId: string;
  readonly quantity: number;
}

export interface P5QuoteRequest {
  readonly items: readonly P5CartLineInput[];
  readonly delivery: {
    readonly governorateCity: string;
    readonly district: string;
    readonly address: string;
  };
}

export interface P5OrderSubmission extends P5QuoteRequest {
  readonly quoteToken: string;
  readonly catalogVersion: string;
  readonly contact: {
    readonly name: string;
    readonly primaryMobile: string;
    readonly email: string;
    readonly spareMobiles: readonly string[];
  };
  readonly delivery: P5QuoteRequest["delivery"] & { readonly notes?: string };
  readonly paymentMethod: "cod" | "instapay" | "card";
  readonly turnstileToken: string;
}

export const P5_CART_LINE_LIMIT = 30;
export const P5_CUSTOMER_HISTORY_LIMIT = 100;
/** Native public controls mirror these existing server text ceilings; P5 normalization remains authority. */
export const P5_PUBLIC_TEXT_LIMITS = { name: 120, email: 254, area: 120, address: 500, notes: 500 } as const;

const cartLineSchema = z.object({
  product_id: z.string().regex(SAFE_ID_PATTERN),
  variant_id: z.string().regex(SAFE_ID_PATTERN),
  quantity: z.number().int().min(1).max(20),
}).strict();

const cartLinesSchema = z.array(cartLineSchema).min(1).max(P5_CART_LINE_LIMIT);

const quoteSchema = z.object({
  items: cartLinesSchema,
  governorate_city: z.string(),
  district: z.string(),
  address: z.string(),
}).strict();

const orderSchema = quoteSchema.extend({
  quote_token: z.string().regex(QUOTE_TOKEN_PATTERN),
  catalog_version: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
  name: z.string(),
  primary_mobile: z.string(),
  email: z.string(),
  spare_mobiles: z.array(z.string()).max(2).optional(),
  delivery_notes: z.string().optional(),
  payment_method: z.enum(["cod", "instapay", "card"]),
  turnstile_token: z.string().min(20).max(2048),
}).strict();

function parseLines(lines: readonly z.infer<typeof cartLineSchema>[]): readonly P5CartLineInput[] {
  const seen = new Set<string>();
  return lines.map((line) => {
    const productId = line.product_id;
    const variantId = line.variant_id;
    const key = `${productId}:${variantId}`;
    if (seen.has(key)) {
      throw new P4ValidationError("P5 cart lines must be distinct product/variant combinations.");
    }
    seen.add(key);
    return { productId, variantId, quantity: line.quantity };
  }).sort((left, right) => `${left.productId}:${left.variantId}`.localeCompare(`${right.productId}:${right.variantId}`));
}

/** Shared strict cart input owner for server requests and the browser's stable-ID handoff. */
export function parseP5CartLines(input: unknown): readonly P5CartLineInput[] {
  return parseLines(validateInput(cartLinesSchema, input));
}

function normalizeEmail(value: string): string {
  const normalized = value.normalize("NFC").trim();
  const parts = normalized.split("@");
  if (
    normalized.length < 3
    || normalized.length > P5_PUBLIC_TEXT_LIMITS.email
    || parts.length !== 2
    || parts[0] === undefined
    || parts[1] === undefined
    || parts[0].length < 1
    || parts[0].length > 64
    || !/^[^\s@<>\u0000-\u001F\u007F]+$/u.test(parts[0])
    || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/u.test(parts[1])
  ) {
    throw new P4ValidationError("P5 email is not valid.");
  }
  return `${parts[0]}@${parts[1].toLowerCase()}`;
}

function deliveryFrom(input: { readonly governorate_city: string; readonly district: string; readonly address: string }): P5QuoteRequest["delivery"] {
  return {
    governorateCity: normalizeBoundedPlainText(input.governorate_city, 2, P5_PUBLIC_TEXT_LIMITS.area, "governorate or city"),
    district: normalizeBoundedPlainText(input.district, 2, P5_PUBLIC_TEXT_LIMITS.area, "district"),
    address: normalizeBoundedPlainText(input.address, 5, P5_PUBLIC_TEXT_LIMITS.address, "address"),
  };
}

export function parseP5QuoteRequest(input: unknown): P5QuoteRequest {
  const parsed = validateInput(quoteSchema, input);
  return { items: parseLines(parsed.items), delivery: deliveryFrom(parsed) };
}

export function parseP5OrderSubmission(input: unknown): P5OrderSubmission {
  const parsed = validateInput(orderSchema, input);
  const primaryMobile = normalizeEgyptianMobile(parsed.primary_mobile);
  const spareMobiles = (parsed.spare_mobiles ?? []).map(normalizeEgyptianMobile);
  if (new Set([primaryMobile, ...spareMobiles]).size !== spareMobiles.length + 1) {
    throw new P4ValidationError("P5 spare mobiles must be distinct and cannot repeat the primary mobile.");
  }
  return {
    items: parseLines(parsed.items),
    delivery: {
      ...deliveryFrom(parsed),
      ...(parsed.delivery_notes === undefined ? {} : { notes: normalizeBoundedPlainText(parsed.delivery_notes, 1, P5_PUBLIC_TEXT_LIMITS.notes, "delivery notes") }),
    },
    quoteToken: parsed.quote_token,
    catalogVersion: parsed.catalog_version,
    contact: {
      name: normalizeBoundedPlainText(parsed.name, 2, P5_PUBLIC_TEXT_LIMITS.name, "customer name"),
      primaryMobile,
      email: normalizeEmail(parsed.email),
      spareMobiles,
    },
    paymentMethod: parsed.payment_method,
    turnstileToken: parsed.turnstile_token,
  };
}

export const P5_STAFF_NOTE_MAX = 1000;
export const P5_CANCELLATION_REASON_MAX = 500;

export function parseP5ExpectedRevision(input: unknown, options: { readonly cancellationReasonRequired?: boolean; readonly codConfirmationRequired?: boolean } = {}): {
  readonly expectedRevision: number;
  readonly note?: string;
  readonly reason?: string;
  readonly collectionConfirmed?: true;
} {
  const parsed = validateInput(z.object({
    expected_revision: z.number().int().min(0),
    note: z.string().optional(),
    reason: z.string().optional(),
    collection_confirmed: z.literal(true).optional(),
  }).strict(), input);
  if (options.cancellationReasonRequired && parsed.reason === undefined) {
    throw new P4ValidationError("P5 cancellation reason is required.");
  }
  if (options.codConfirmationRequired && parsed.collection_confirmed !== true) {
    throw new P4ValidationError("P5 COD collection confirmation is required.");
  }
  return {
    expectedRevision: parsed.expected_revision,
    ...(parsed.note === undefined ? {} : { note: normalizeBoundedPlainText(parsed.note, 1, P5_STAFF_NOTE_MAX, "staff note") }),
    ...(parsed.reason === undefined ? {} : { reason: normalizeBoundedPlainText(parsed.reason, 1, P5_CANCELLATION_REASON_MAX, "cancellation reason") }),
    ...(parsed.collection_confirmed === true ? { collectionConfirmed: true as const } : {}),
  };
}

export function parseP5BoundedLimit(value: string | undefined, fallback: number, maximum: number): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new P4ValidationError(`P5 limit must be an integer from 1 through ${maximum}.`);
  }
  return parsed;
}

export const P5_SEARCH_MIN = 2;
export const P5_SEARCH_MAX = 80;

export function parseP5Search(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  const normalized = value.normalize("NFC").trim();
  if (normalized.length < P5_SEARCH_MIN || normalized.length > P5_SEARCH_MAX || /[\u0000-\u001F\u007F<>]/u.test(normalized)) {
    throw new P4ValidationError("P5 search is not valid.");
  }
  return normalized;
}

export function parseP5OrderStatus(value: string | undefined): "new" | "contacted" | "confirmed" | "completed" | "cancelled" | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (["new", "contacted", "confirmed", "completed", "cancelled"].includes(value)) {
    return value as "new" | "contacted" | "confirmed" | "completed" | "cancelled";
  }
  throw new P4ValidationError("P5 order status is not valid.");
}

export function parseP5Day(value: string | undefined, label: string): Date {
  if (value === undefined || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw new P4ValidationError(`P5 ${label} must be an ISO calendar date.`);
  }
  const timestamp = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(timestamp.getTime()) || timestamp.toISOString().slice(0, 10) !== value) {
    throw new P4ValidationError(`P5 ${label} must be an ISO calendar date.`);
  }
  return timestamp;
}

export { requireUuid };
