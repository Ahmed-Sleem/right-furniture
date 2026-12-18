/**
 * Explicitly injected initial InstaPay continuation with a gated HTTP allowlist. It shares
 * P5's transaction and P6's signer; it is not a public lookup, upload route or
 * replacement-capability issuer. Production instructions remain DEC-03/P0b.
 */
import * as z from "zod";
import { instapayInstructionsSchema, parseInstapayInstructions } from "./instapay-instructions.js";

import type { SqlExecutor } from "../database-boundary.js";
import { validateInput } from "../validation.js";
import { instructionsSchema, parseL4InstapayInstructions, type L4InstapayInstructions } from "./l4-instapay-instructions.js";
import { P6ProofCapabilityService } from "./p6-capability.js";

export type { L4InstapayInstructions } from "./l4-instapay-instructions.js";

const configurationSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("synthetic"), instructions: instructionsSchema }).strict(),
  z.object({ mode: z.literal("manual"), instructions: instapayInstructionsSchema }).strict(),
]);

export type L4InstapayContinuation =
  | {
    readonly kind: "awaiting_proof";
    readonly transferCode: string;
    readonly expectedTotalPiastres: number;
    readonly currency: "EGP";
    readonly instructions: L4InstapayInstructions;
    readonly proofUpload: { readonly capability: string; readonly expiresAt: string };
  }
  | { readonly kind: "support_required" };

export class L4InstapayReceiptUnavailableError extends Error {
  public constructor() {
    super("The manual-transfer continuation is unavailable.");
    this.name = "L4InstapayReceiptUnavailableError";
  }
}

export interface L4InstapayReceiptRow extends Record<string, unknown> {
  readonly id: string;
  readonly public_reference: string;
  readonly manual_reference: string | null;
  readonly amount_piastres: number | string;
  readonly total_piastres: number | string;
  readonly currency: string;
  readonly state: string;
  readonly payment_state: string;
  readonly capability_version: number | string;
  readonly capability_expires_at: string | Date | null;
  readonly capability_consumed_at: string | Date | null;
  readonly manual_instructions_snapshot: unknown;
}

/** Never composed by default; the complete bound application explicitly injects manual mode. */
export class L4InstapayReceiptService {
  private readonly initialInstructions: L4InstapayInstructions;
  private readonly parseInstructions: typeof parseInstapayInstructions;

  public constructor(configuration: unknown, private readonly capabilities: P6ProofCapabilityService) {
    const parsed = validateInput(configurationSchema, configuration);
    this.parseInstructions = parsed.mode === "synthetic" ? parseL4InstapayInstructions : parseInstapayInstructions;
    this.initialInstructions = this.parseInstructions(parsed.instructions);
  }

  /** Pre-sign before a native batch: signer failure must not commit an unusable fresh order.
   * A native participant persists only the snapshot/expiry/version, never the returned capability. */
  public async prepareInitial(attemptId: string, orderId: string, reference: string, transferCode:string, amount: number, now: number) {
    const expiresAt=this.capabilities.expiresAt(), instructions={...this.initialInstructions};
    const continuation=await this.fromSnapshot({id:attemptId,public_reference:reference,manual_reference:transferCode,
      amount_piastres:amount,total_piastres:amount,currency:"EGP",state:"awaiting_proof",payment_state:"awaiting_proof",
      capability_version:1,capability_expires_at:expiresAt,capability_consumed_at:null,manual_instructions_snapshot:instructions},now);
    if(continuation.kind!=="awaiting_proof") throw new L4InstapayReceiptUnavailableError();
    return {attemptId,orderId,reference,expiresAt,instructions,proofUpload:continuation.proofUpload};
  }

  /** Caller must be inside the fresh order transaction; any failure aborts it. */
  public async initialize(database: SqlExecutor, orderId: string, reference: string, now: number): Promise<L4InstapayContinuation> {
    const expiresAt = this.capabilities.expiresAt();
    const claimed = await database.query<{ id: string }>(`
      UPDATE payment_attempts SET capability_version = 1, capability_expires_at = $1,
        manual_instructions_snapshot = $2::jsonb, updated_at = $3
      WHERE order_id = $4 AND method = 'instapay' AND state = 'awaiting_proof'
        AND capability_version = 0 AND capability_expires_at IS NULL
        AND capability_consumed_at IS NULL AND manual_instructions_snapshot IS NULL
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id = $4 AND o.public_reference = $5
          AND o.payment_method = 'instapay' AND o.payment_state = 'awaiting_proof')
      RETURNING id;
    `, [expiresAt, JSON.stringify(this.initialInstructions), new Date(now).toISOString(), orderId, reference]);
    if (claimed.rows[0] === undefined) throw new L4InstapayReceiptUnavailableError();
    const continuation = await this.replay(database, reference, now);
    if (continuation.kind !== "awaiting_proof") throw new L4InstapayReceiptUnavailableError();
    return continuation;
  }

  /** Only P5's successful fingerprint/TTL claim may select this read-only path. */
  public async replay(database: SqlExecutor, reference: string, now: number): Promise<L4InstapayContinuation> {
    const result = await database.query<L4InstapayReceiptRow>(`
      SELECT a.id, o.public_reference, a.manual_reference, a.amount_piastres, o.total_piastres,
        a.currency, a.state, o.payment_state, a.capability_version, a.capability_expires_at,
        a.capability_consumed_at, a.manual_instructions_snapshot
      FROM payment_attempts a JOIN orders o ON o.id = a.order_id
      WHERE o.public_reference = $1 AND o.payment_method = 'instapay' AND a.method = 'instapay';
    `, [reference]);
    return this.fromSnapshot(result.rows[0], now);
  }

  /** Shared native/PG projection; the caller must have proved a successful original order idempotency claim. */
  public async fromSnapshot(row: L4InstapayReceiptRow | undefined, now: number): Promise<L4InstapayContinuation> {
    if (
      row === undefined || row.manual_instructions_snapshot === null
      || row.state !== "awaiting_proof" || row.payment_state !== "awaiting_proof"
      || Number(row.capability_version) !== 1 || row.capability_consumed_at !== null
      || row.capability_expires_at === null || new Date(row.capability_expires_at).getTime() <= now
    ) return { kind: "support_required" };
    const amount = Number(row.amount_piastres);
    if (row.manual_reference === null || !Number.isSafeInteger(amount) || amount <= 0
      || amount !== Number(row.total_piastres) || row.currency !== "EGP") throw new L4InstapayReceiptUnavailableError();
    try {
      const snapshot = this.parseInstructions(row.manual_instructions_snapshot);
      const proofUpload = await this.capabilities.issue({
        attemptId: row.id, orderReference: row.public_reference,
        capabilityVersion: Number(row.capability_version),
        expiresAt: new Date(row.capability_expires_at).toISOString(),
      });
      return {
        kind: "awaiting_proof", transferCode: row.manual_reference,
        expectedTotalPiastres: amount, currency: "EGP", instructions: snapshot, proofUpload,
      };
    } catch {
      // No signer/configuration error may reflect token material or recipients.
      throw new L4InstapayReceiptUnavailableError();
    }
  }
}

/** Explicit HTTP allowlist; caller must gate it behind the complete proof bundle. */
export function projectL4InstapayContinuation(value: L4InstapayContinuation) {
  if (value.kind === "support_required") return { kind: "support_required" as const };
  return {
    kind: "awaiting_proof" as const,
    transfer_code: value.transferCode,
    expected_total_piastres: value.expectedTotalPiastres,
    currency: value.currency,
    instructions: {
      version: value.instructions.version,
      recipient_label: value.instructions.recipientLabel,
      recipient_address: value.instructions.recipientAddress,
    },
    proof_upload: { capability: value.proofUpload.capability, expires_at: value.proofUpload.expiresAt },
  };
}
