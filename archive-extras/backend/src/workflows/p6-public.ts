import { Hono } from "hono";
import { MultipartParser, getMultipartBoundary, type MultipartPart } from "@remix-run/multipart-parser";

import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import { P6_PUBLIC_ROUTE_MANIFEST } from "../routes.js";
import type { P4TurnstileVerifier } from "./p4-repository.js";
import { requireIdempotencyKey } from "./p4-validation.js";
import type { P5WorkflowConfig } from "./p5-config.js";
import { P6_MAX_PROOF_BYTES, P6ProofValidationError } from "./p6-image.js";
import { isP6OrderReference } from "./p6-reference.js";
import { P6DomainError } from "./p6-repository.js";
import type { P6ProofWorkflow } from "./p6-workflow.js";
import { applyPublicResponseHeaders } from "./public-http.js";

import { P6_PROOF_ACTION } from "./p6-proof-contract.js";
export { P6_PROOF_ACTION } from "./p6-proof-contract.js";
export const P6_MULTIPART_BODY_LIMIT = P6_MAX_PROOF_BYTES + 16 * 1024;

/** Injected policy seam only. No client-selected identity, raw request, or credential is sent to it. */
export interface P6ProofRateLimiter {
  consume(input: { readonly action: typeof P6_PROOF_ACTION; readonly requestId: string }): Promise<boolean>;
}

export interface P6PublicProofDependencies {
  readonly mode: "synthetic" | "manual";
  readonly workflow: P6ProofWorkflow;
  readonly rateLimiter: P6ProofRateLimiter;
}

export function isP6PublicProofComplete(value: unknown): value is P6PublicProofDependencies {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<P6PublicProofDependencies>;
  return (candidate.mode === "synthetic" || candidate.mode === "manual")
    && typeof candidate.workflow?.submitProof === "function"
    && typeof candidate.rateLimiter?.consume === "function";
}

class ProofHttpError extends Error {
  public constructor(public readonly status: number, public readonly code: SafeErrorCode = "bad_request") {
    super("The proof submission could not be accepted.");
  }
}

interface ProofForm {
  readonly capability: string;
  readonly turnstileToken: string;
  readonly bytes: Uint8Array;
}

function multipartBoundary(request: Request): string {
  const type = request.headers.get("Content-Type") ?? "";
  // Only the standard form-data boundary parameter is admitted; no duplicate/ambiguous parameters.
  if (type.length > 256 || !/^multipart\/form-data\s*;\s*boundary=(?:"[a-z0-9'()+_,./:=?\-]{1,70}"|[a-z0-9'()+_,./:=?\-]{1,70})\s*$/iu.test(type)) throw new ProofHttpError(400);
  const boundary = getMultipartBoundary(type);
  if (boundary === null) throw new ProofHttpError(400);
  return boundary;
}

/** All bytes/framing are validated before any capability consumption or object operation. */
async function readProofForm(request: Request, boundary: string): Promise<ProofForm> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && (!/^\d{1,10}$/u.test(declared) || Number(declared) > P6_MULTIPART_BODY_LIMIT)) throw new ProofHttpError(413, "payload_too_large");
  if (request.body === null) throw new ProofHttpError(400);
  const reader = request.body.getReader();
  const parser = new MultipartParser(boundary, {
    maxHeaderSize: 1024, maxFileSize: P6_MAX_PROOF_BYTES,
    maxParts: 3, maxTotalSize: P6_MAX_PROOF_BYTES + 4096 + 2048,
  });
  let size = 0;
  let finished = false;
  const parts = new Map<string, MultipartPart>();
  // The parser retains content chunks. Coalesce tiny transport fragments so a
  // 2 MiB one-byte stream cannot create millions of retained chunk objects.
  let block = new Uint8Array(16 * 1024);
  let used = 0;
  function acceptBlock(bytes: Uint8Array): void {
    for (const part of parser.write(bytes)) {
      const name = part.name;
      if (name === undefined || !["proof", "capability", "turnstile_token"].includes(name) || parts.has(name)) throw new ProofHttpError(400);
      if (Object.keys(part.headers).some((key) => !["content-disposition", "content-type"].includes(key))
        || !/^form-data\s*;/iu.test(part.headers["content-disposition"] ?? "")
        || /,\s*form-data(?:;|$)/iu.test(part.headers["content-disposition"] ?? "")) throw new ProofHttpError(400);
      if (name === "proof" ? !part.isFile : !part.isText) throw new ProofHttpError(400);
      const limit = name === "capability" ? 4096 : name === "turnstile_token" ? 2048 : P6_MAX_PROOF_BYTES;
      if (part.size < 1 || part.size > limit) throw new ProofHttpError(400);
      parts.set(name, part);
    }
  }
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > P6_MULTIPART_BODY_LIMIT) throw new ProofHttpError(413, "payload_too_large");
      let offset = 0;
      while (offset < next.value.byteLength) {
        const count = Math.min(block.byteLength - used, next.value.byteLength - offset);
        block.set(next.value.subarray(offset, offset + count), used);
        used += count;
        offset += count;
        if (used === block.byteLength) {
          acceptBlock(block);
          // Never overwrite memory retained by the parser or completed parts.
          block = new Uint8Array(block.byteLength);
          used = 0;
        }
      }
    }
    if (used > 0) acceptBlock(block.subarray(0, used));
    // Do not act on the last yielded part until EOF and the closing suffix have been validated.
    parser.finish();
    if (declared !== null && Number(declared) !== size) throw new ProofHttpError(400);
    if (parts.size !== 3) throw new ProofHttpError(400);
    const capability = parts.get("capability")!.text;
    const turnstileToken = parts.get("turnstile_token")!.text;
    if (!/^[a-z0-9_.-]{1,4096}$/iu.test(capability) || !/^[!-~]{1,2048}$/u.test(turnstileToken)) throw new ProofHttpError(400);
    finished = true;
    return { capability, turnstileToken, bytes: parts.get("proof")!.bytes };
  } catch (error) {
    if (error instanceof ProofHttpError) throw error;
    throw new ProofHttpError(400);
  } finally {
    if (!finished) {
      try { await reader.cancel(); } catch { /* Never disclose a source/cancellation exception. */ }
    }
    reader.releaseLock();
  }
}

/** Reachable only through the complete explicitly injected P5 receipt/proof bundle; synthetic mode retains its test-host gate. */
export function createP6PublicRequestHandler(
  config: P5WorkflowConfig,
  dependencies: P6PublicProofDependencies,
  turnstileVerifier: P4TurnstileVerifier,
): (request: Request) => Promise<Response> {
  if (!isP6PublicProofComplete(dependencies) || typeof turnstileVerifier?.verify !== "function"
    || (dependencies.mode === "synthetic" && !config.expectedPublicHost.endsWith(".test"))) throw new Error("The proof bundle is incomplete.");
  const app = new Hono<{ Variables: { requestId: string } }>();
  app.use("*", async (context, next) => {
    const requestId = requestIdFromHeader(context.req.header("X-Request-ID"));
    context.set("requestId", requestId);
    context.header("X-Request-ID", requestId);
    await next();
    applyPublicResponseHeaders(context.res.headers);
  });
  app.post(P6_PUBLIC_ROUTE_MANIFEST[0].path, async (context) => {
    const request = context.req.raw;
    const url = new URL(request.url);
    if (!isExactHttpsHostRequest(request, config.expectedPublicHost) || request.headers.get("Origin") !== config.expectedPublicOrigin) throw new ProofHttpError(404, "not_found");
    const reference = context.req.param("publicReference");
    if (url.search !== "" || !isP6OrderReference(reference)) throw new ProofHttpError(400);
    let key: string;
    try { key = requireIdempotencyKey(context.req.header("Idempotency-Key")); }
    catch { throw new ProofHttpError(400); }
    const boundary = multipartBoundary(request);
    let allowed: boolean;
    try { allowed = await dependencies.rateLimiter.consume({ action: P6_PROOF_ACTION, requestId: context.get("requestId") }); }
    catch { throw new ProofHttpError(503, "service_unavailable"); }
    if (allowed !== true) throw new ProofHttpError(429, "too_many_requests");
    const form = await readProofForm(request, boundary);
    let verification;
    try {
      verification = await turnstileVerifier.verify({ token: form.turnstileToken, expectedAction: P6_PROOF_ACTION, expectedHostname: config.expectedTurnstileHostname });
    } catch { throw new ProofHttpError(503, "service_unavailable"); }
    if (verification.success !== true || verification.action !== P6_PROOF_ACTION || verification.hostname !== config.expectedTurnstileHostname) throw new ProofHttpError(422, "unprocessable_entity");
    await dependencies.workflow.submitProof(form.capability, [form.bytes], { orderReference: reference, idempotencyKey: key });
    return context.json({ data: { reference, payment_state: "awaiting_manual_check" }, request_id: context.get("requestId") });
  });
  app.notFound((context) => context.json(safeErrorEnvelope("not_found", "The requested route does not exist.", context.get("requestId")), 404));
  app.onError((error, context) => {
    let status = 503;
    let code: SafeErrorCode = "service_unavailable";
    if (error instanceof ProofHttpError) { status = error.status; code = error.code; }
    else if (error instanceof P6ProofValidationError) { status = 422; code = "unprocessable_entity"; }
    else if (error instanceof P6DomainError) {
      if (error.code === "idempotency_conflict") { status = 409; code = "conflict"; }
      else if (!["object_mismatch", "revision_conflict", "service_unavailable"].includes(error.code)) { status = 422; code = "unprocessable_entity"; }
    }
    return new Response(JSON.stringify(safeErrorEnvelope(code, "The proof submission could not be accepted.", context.get("requestId"))), {
      status, headers: { "Content-Type": "application/json" },
    });
  });
  return async (request) => await app.fetch(request);
}
