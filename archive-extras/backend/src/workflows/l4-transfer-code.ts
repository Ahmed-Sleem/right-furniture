/**
 * Internal transfer-note code allocation inside the caller's order transaction.
 * This conservative format is local/test candidate policy only: DEC-11/P0b
 * must approve the real note-entry/search format before customer activation.
 * Codes are reconciliation labels, never credentials or public lookup keys.
 */
import type { SqlExecutor } from "../database-boundary.js";

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 12;
const CODE_PATTERN = new RegExp(`^RF-[${ALPHABET}]{${CODE_LENGTH}}$`, "u");
export const L4_TRANSFER_CODE_MAX_ATTEMPTS = 5;

/** Intentionally contains no candidate, database detail, or customer information. */
export class L4TransferCodeUnavailableError extends Error {
  public constructor() {
    super("The transfer reference could not be allocated.");
    this.name = "L4TransferCodeUnavailableError";
  }
}

/** 32 symbols divide 256 exactly, so masking each CSPRNG byte is unbiased. */
export function generateL4TransferCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return `RF-${[...bytes].map((byte) => ALPHABET[byte & 31]!).join("")}`;
}

export interface L4InstapayAttemptInput {
  readonly receiptDelivery?: "telegram";
  readonly attemptId: string;
  readonly orderId: string;
  readonly amountPiastres: number;
  readonly timestamp: string;
}

/**
 * The existing unique manual_reference index is the sole collision arbiter.
 * Only that conflict is ignored; other constraint/storage failures propagate
 * so the enclosing order transaction rolls back. No nested transaction or
 * preflight SELECT, and no persisted code outside payment_attempts.
 */
export async function insertL4InstapayAttempt(
  database: SqlExecutor,
  input: L4InstapayAttemptInput,
  codeFactory: () => string = generateL4TransferCode,
): Promise<void> {
  for (let attempt = 0; attempt < L4_TRANSFER_CODE_MAX_ATTEMPTS; attempt += 1) {
    let code: string;
    try {
      code = codeFactory();
    } catch {
      throw new L4TransferCodeUnavailableError();
    }
    if (typeof code !== "string" || !CODE_PATTERN.test(code)) throw new L4TransferCodeUnavailableError();
    const inserted = await database.query<{ id: string }>(`
      INSERT INTO payment_attempts (
        id, order_id, method, amount_piastres, currency, state, manual_reference, created_at, updated_at, receipt_delivery_mode
      ) VALUES ($1, $2, 'instapay', $3, 'EGP', 'awaiting_proof', $4, $5, $5, $6)
      ON CONFLICT (manual_reference) DO NOTHING
      RETURNING id;
    `, [input.attemptId, input.orderId, input.amountPiastres, code, input.timestamp, input.receiptDelivery ?? "private"]);
    if (inserted.rows[0] !== undefined) return;
  }
  throw new L4TransferCodeUnavailableError();
}
