import { P6ProofCapabilityService } from "../../src/workflows/p6-capability.js";
import { P6ProofRepository } from "../../src/workflows/p6-repository.js";
import type { P6PrivateObjectStore } from "../../src/workflows/p6-store.js";
import { P6ProofWorkflow } from "../../src/workflows/p6-workflow.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./pglite.js";

export const P6_NOW = Date.parse("2027-04-15T09:00:00.000Z");
export const P6_CSRF_TOKEN = "s".repeat(32);
export const P6_ORDER_ID = "20000000-0000-7000-8000-000000000001";
export const P6_ATTEMPT_ID = "30000000-0000-7000-8000-000000000001";
export const P6_ORDER_REFERENCE = "RF-SYNTHETIC-INSTAPAY-0001";

export function createP6SequenceFactory(): () => string {
  let sequence = 1;
  return () => {
    const tail = String(sequence).padStart(12, "0");
    sequence += 1;
    return `90000000-0000-7000-8000-${tail}`;
  };
}

export class SyntheticPrivateObjectStore implements P6PrivateObjectStore {
  private readonly fences = new Set<string>();
  private readonly values = new Map<string, { readonly bytes: Uint8Array; readonly mediaType: "image/jpeg" | "image/png" | "image/webp" }>();

  public async put(input: { readonly objectKey: string; readonly bytes: Uint8Array; readonly mediaType: "image/jpeg" | "image/png" | "image/webp" }): Promise<void> {
    if (this.values.has(input.objectKey) || this.fences.has(input.objectKey)) throw new Error("Synthetic create-once conflict.");
    this.values.set(input.objectKey, { bytes: new Uint8Array(input.bytes), mediaType: input.mediaType });
  }

  public async fenceMissing(objectKey: string): Promise<boolean> {
    if (this.values.has(objectKey)) return false;
    this.fences.add(objectKey);
    return true;
  }

  public async get(objectKey: string): Promise<{ readonly bytes: Uint8Array; readonly mediaType: "image/jpeg" | "image/png" | "image/webp" } | undefined> {
    const value = this.values.get(objectKey);
    return value === undefined ? undefined : { bytes: new Uint8Array(value.bytes), mediaType: value.mediaType };
  }

  public async delete(objectKey: string): Promise<void> {
    this.values.delete(objectKey);
  }

  public has(objectKey: string): boolean {
    return this.values.has(objectKey);
  }

  public tamper(objectKey: string, bytes: Uint8Array): void {
    const current = this.values.get(objectKey);
    if (current !== undefined) this.values.set(objectKey, { bytes: new Uint8Array(bytes), mediaType: current.mediaType });
  }
}

/** A synthetically shaped PNG only; it contains no real customer/payment information. */
export function p6Png(width = 2, height = 2): Uint8Array {
  // Structurally complete synthetic PNG: IHDR, non-empty IDAT, then IEND.
  // The arbitrary payload carries no real customer/payment information.
  const bytes = new Uint8Array(58);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82], 0);
  bytes[16] = (width >>> 24) & 0xff;
  bytes[17] = (width >>> 16) & 0xff;
  bytes[18] = (width >>> 8) & 0xff;
  bytes[19] = width & 0xff;
  bytes[20] = (height >>> 24) & 0xff;
  bytes[21] = (height >>> 16) & 0xff;
  bytes[22] = (height >>> 8) & 0xff;
  bytes[23] = height & 0xff;
  bytes.set([8, 6, 0, 0, 0], 24);
  // The IHDR checksum is deliberately not meaningful because the local parser
  // validates safe framing rather than acting as a full PNG codec.
  bytes.set([0, 0, 0, 1, 73, 68, 65, 84, 0, 0, 0, 0, 0], 33);
  bytes.set([0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0], 46);
  return bytes;
}

export async function createP6SyntheticStore(input?: { readonly database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>; readonly now: number }): Promise<{
  readonly database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>;
  readonly repository: P6ProofRepository;
  readonly capabilities: P6ProofCapabilityService;
  readonly objects: SyntheticPrivateObjectStore;
  readonly workflow: P6ProofWorkflow;
  readonly advance: (milliseconds: number) => void;
}> {
  const database = input?.database ?? await createMigratedSyntheticDatabase();
  const ids = createP6SequenceFactory();
  let now = input?.now ?? P6_NOW;
  const repository = new P6ProofRepository(pgliteExecutor(database), {
    now: () => now,
    idFactory: ids,
    objectKeyFactory: (() => {
      let number = 1;
      return () => `proof/synthetic-${String(number++).padStart(32, "0")}`;
    })(),
  });
  const capabilities = new P6ProofCapabilityService(new TextEncoder().encode("synthetic-p6-capability-key-material-0001"), { now: () => now });
  const objects = new SyntheticPrivateObjectStore();
  const workflow = new P6ProofWorkflow(repository, capabilities, objects);
  await database.exec(`
    INSERT INTO customers (id, primary_mobile_e164, latest_name)
    VALUES ('10000000-0000-7000-8000-000000000001', '+201012345678', 'Synthetic proof customer');
    INSERT INTO orders (
      id, public_reference, customer_id, payment_method, payment_state, catalog_version,
      subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot
    ) VALUES (
      '${P6_ORDER_ID}', '${P6_ORDER_REFERENCE}', '10000000-0000-7000-8000-000000000001', 'instapay', 'awaiting_proof', 'synthetic-v1',
      250000, 100000, 350000, '{"name":"Synthetic proof customer"}'::jsonb, '{"city":"Cairo"}'::jsonb
    );
    INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, manual_reference)
    VALUES ('${P6_ATTEMPT_ID}', '${P6_ORDER_ID}', 'instapay', 350000, 'awaiting_proof', 'RF-SYNTHETIC-TRANSFER-0001');
  `);
  return { database, repository, capabilities, objects, workflow, advance: (milliseconds: number) => { now += milliseconds; } };
}

export function p6Jpeg(width = 3, height = 2): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >>> 8) & 0xff, height & 0xff, (width >>> 8) & 0xff, width & 0xff, 0x03,
    0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9,
  ]);
}

export function p6Webp(width = 2, height = 2): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([82, 73, 70, 70, 22, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88, 10, 0, 0, 0], 0);
  bytes[24] = (width - 1) & 0xff;
  bytes[25] = ((width - 1) >>> 8) & 0xff;
  bytes[26] = ((width - 1) >>> 16) & 0xff;
  bytes[27] = (height - 1) & 0xff;
  bytes[28] = ((height - 1) >>> 8) & 0xff;
  bytes[29] = ((height - 1) >>> 16) & 0xff;
  return bytes;
}
