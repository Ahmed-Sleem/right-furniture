import type { SqlExecutor } from "../database-boundary.js";

export class IdempotencyFingerprintConflictError extends Error {
  public constructor() {
    super("The idempotency key belongs to a different request fingerprint.");
    this.name = "IdempotencyFingerprintConflictError";
  }
}

/**
 * The key record remains append-only, so expiry ends only safe-response replay:
 * it does not permit a key to be recycled into a second write.
 */
export class IdempotencyReplayExpiredError extends Error {
  public constructor() {
    super("The idempotency key replay window has expired.");
    this.name = "IdempotencyReplayExpiredError";
  }
}

export interface IdempotencyClaimInput {
  readonly scope: string;
  readonly route: string;
  readonly key: string;
  readonly fingerprint: string;
  readonly safeResponseReference: string;
  readonly now: number;
  readonly ttlSeconds: number;
  readonly idFactory: () => string;
}

/**
 * Owns the append-only idempotency claim/replay rule used by every local
 * workflow repository. The reference is written with the initial INSERT so it
 * never attempts an illegal update of the append-only key record.
 */
export async function claimIdempotency(
  database: SqlExecutor,
  input: IdempotencyClaimInput,
): Promise<string | undefined> {
  const timestamp = new Date(input.now).toISOString();
  const expiry = new Date(input.now + input.ttlSeconds * 1_000).toISOString();
  const inserted = await database.query<{ id: string }>(`
    INSERT INTO idempotency_keys (
      id, scope, route, idempotency_key, request_fingerprint, safe_response_reference, expires_at, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (scope, route, idempotency_key) DO NOTHING
    RETURNING id;
  `, [
    input.idFactory(), input.scope, input.route, input.key, input.fingerprint,
    input.safeResponseReference, expiry, timestamp,
  ]);
  if (inserted.rows[0] !== undefined) {
    return undefined;
  }
  const existing = await database.query<{ request_fingerprint: string; safe_response_reference: string | null; expires_at: string | Date }>(`
    SELECT request_fingerprint, safe_response_reference, expires_at
    FROM idempotency_keys WHERE scope = $1 AND route = $2 AND idempotency_key = $3;
  `, [input.scope, input.route, input.key]);
  const row = existing.rows[0];
  if (row === undefined || row.request_fingerprint !== input.fingerprint || row.safe_response_reference === null) {
    throw new IdempotencyFingerprintConflictError();
  }
  if (new Date(row.expires_at).getTime() <= input.now) {
    throw new IdempotencyReplayExpiredError();
  }
  return row.safe_response_reference;
}
