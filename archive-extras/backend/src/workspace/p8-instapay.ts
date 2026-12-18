/** Transient manual-transfer receipt/upload model only; P5/P6 remain payment and image authority. */
import * as z from "zod";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
import { parseInstapayInstructions, type InstapayInstructions } from "../workflows/instapay-instructions.js";
import { requireIdempotencyKey } from "../workflows/p4-validation.js";
import { P6_MAX_PROOF_BYTES } from "../workflows/p6-image.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { isP6ReviewCode } from "../workflows/p6-review.js";
import { assertP8RelativeApiPath, type P8HttpRequest } from "./p8-contract.js";

export interface P8AwaitingProofReceipt {
  readonly kind: "manual_transfer_awaiting_proof";
  readonly reference: string;
  readonly paymentState: "awaiting_proof";
  readonly transferCode: string;
  readonly expectedTotalPiastres: number;
  readonly currency: "EGP";
  readonly instructions: InstapayInstructions;
  readonly proofUpload: { readonly capability: string; readonly expiresAt: string };
}
export interface P8TransferSupportReceipt { readonly kind: "manual_transfer_support_required"; readonly reference: string }
const PROOF_CAPABILITY_MAX = 4096;
export const P8_PROOF_VERIFICATION_MAX_BYTES = 2048;
const continuationSchema = z.object({
  kind: z.literal("awaiting_proof"), transfer_code: z.string().refine(isP6ReviewCode),
  expected_total_piastres: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), currency: z.literal("EGP"),
  instructions: z.object({ version: z.string(), recipient_label: z.string(), recipient_address: z.string() }),
  proof_upload: z.object({ capability: z.string().min(1).max(PROOF_CAPABILITY_MAX).regex(/^[!-~]+$/u), expires_at: z.string().max(64) }),
});

/** Only the original safe continuation is kept; unrelated server fields never enter the client model. */
export function p8InstapayContinuation(reference: string, raw: unknown, now: number): P8AwaitingProofReceipt | P8TransferSupportReceipt | undefined {
  if (!isP6OrderReference(reference) || !Number.isFinite(now)) return undefined;
  if (raw === undefined || (raw !== null && typeof raw === "object" && "kind" in raw && raw.kind === "support_required")) {
    return { kind: "manual_transfer_support_required", reference };
  }
  const result = continuationSchema.safeParse(raw);
  if (!result.success) return undefined;
  const value = result.data;
  const expires = parseStrictExplicitOffsetTimestamp(value.proof_upload.expires_at);
  if (expires === undefined) return undefined;
  try {
    const instructions = parseInstapayInstructions({ version: value.instructions.version, recipientLabel: value.instructions.recipient_label, recipientAddress: value.instructions.recipient_address });
    if (expires.getTime() <= now) return { kind: "manual_transfer_support_required", reference };
    return {
      kind: "manual_transfer_awaiting_proof", reference, paymentState: "awaiting_proof",
      transferCode: value.transfer_code, expectedTotalPiastres: value.expected_total_piastres, currency: "EGP", instructions,
      proofUpload: { capability: value.proof_upload.capability, expiresAt: value.proof_upload.expires_at },
    };
  } catch { return undefined; }
}

/** One caller-held original receipt, one file and fresh verification per explicit attempt; no automatic retry/cache. */
export function p8ProofUploadRequest(receipt: P8AwaitingProofReceipt, proof: Blob, turnstileToken: string, idempotencyKey: string, now = Date.now()): P8HttpRequest {
  if (receipt.kind !== "manual_transfer_awaiting_proof" || receipt.paymentState !== "awaiting_proof") throw new Error("P8 proof requires the active original receipt.");
  const active = p8InstapayContinuation(receipt.reference, {
    kind: "awaiting_proof", transfer_code: receipt.transferCode, expected_total_piastres: receipt.expectedTotalPiastres, currency: receipt.currency,
    instructions: { version: receipt.instructions.version, recipient_label: receipt.instructions.recipientLabel, recipient_address: receipt.instructions.recipientAddress },
    proof_upload: { capability: receipt.proofUpload.capability, expires_at: receipt.proofUpload.expiresAt },
  }, now);
  if (active?.kind !== "manual_transfer_awaiting_proof") throw new Error("P8 transfer needs phone support; no replacement upload is available.");
  const body = proofForm(active.proofUpload.capability, proof, turnstileToken);
  requireIdempotencyKey(idempotencyKey);
  const path = `/api/v1/public/orders/${active.reference}/instapay-proof`;
  assertP8RelativeApiPath(path);
  // Native FormData must set its own multipart boundary; never supply Content-Type here.
  return { method: "POST", path, headers: { "Idempotency-Key": idempotencyKey, "Cache-Control": "no-store" }, body };
}


/** Shared canonical multipart owner: never forward an original filename/type or unknown/duplicate field. */
function proofForm(capability: unknown, proof: unknown, token: unknown): FormData {
  if (typeof capability !== "string" || capability.length < 1 || capability.length > PROOF_CAPABILITY_MAX || !/^[!-~]+$/u.test(capability)) throw new Error("P8 proof requires a bounded capability.");
  if (!(proof instanceof Blob) || proof.size < 1 || proof.size > P6_MAX_PROOF_BYTES) throw new Error("P8 proof must be one bounded file.");
  if (typeof token !== "string" || token.length < 1 || new TextEncoder().encode(token).byteLength > P8_PROOF_VERIFICATION_MAX_BYTES) throw new Error("P8 proof requires fresh verification.");
  const body = new FormData();
  body.append("capability", capability);
  body.append("turnstile_token", token);
  body.append("proof", proof.slice(0, proof.size, "application/octet-stream"), "proof");
  return body;
}

/** Snapshot and validate an existing P8 multipart request before dispatch; no file decoding or persistence. */
export function copyP8ProofUploadBody(input: FormData): FormData {
  const expected = ["capability", "turnstile_token", "proof"];
  const seen = new Set<string>();
  for (const name of input.keys()) {
    if (!expected.includes(name) || seen.has(name)) throw new Error("P8 proof requires exactly three fields.");
    seen.add(name);
  }
  if (seen.size !== expected.length) throw new Error("P8 proof requires exactly three fields.");
  return proofForm(input.get("capability"), input.get("proof"), input.get("turnstile_token"));
}

/** The same canonical multipart builder is reused by the hidden Telegram receipt client. */
export { proofForm as createP8ProofUploadBody };
