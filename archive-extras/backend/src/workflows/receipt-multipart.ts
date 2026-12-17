/** Shared bounded receipt framing only. No image validation, storage, capability issuance or provider I/O. */
import { MultipartParser, getMultipartBoundary, type MultipartPart } from "@remix-run/multipart-parser";
import type { SafeErrorCode } from "../errors.js";
import { P6_MAX_PROOF_BYTES } from "./p6-image.js"; // Byte ceiling only, never image interpretation.
export const P6_MULTIPART_BODY_LIMIT = P6_MAX_PROOF_BYTES + 16 * 1024;

export class ProofHttpError extends Error {
  public constructor(public readonly status: number, public readonly code: SafeErrorCode = "bad_request") {
    super("The proof submission could not be accepted.");
  }
}

interface ProofForm {
  readonly capability: string;
  readonly turnstileToken: string;
  readonly bytes: Uint8Array;
}

export function multipartBoundary(request: Request): string {
  const type = request.headers.get("Content-Type") ?? "";
  // Only the standard form-data boundary parameter is admitted; no duplicate/ambiguous parameters.
  if (type.length > 256 || !/^multipart\/form-data\s*;\s*boundary=(?:"[a-z0-9'()+_,./:=?\-]{1,70}"|[a-z0-9'()+_,./:=?\-]{1,70})\s*$/iu.test(type)) throw new ProofHttpError(400);
  const boundary = getMultipartBoundary(type);
  if (boundary === null) throw new ProofHttpError(400);
  return boundary;
}

/** All bytes/framing are validated before any capability consumption or object operation. */
export function readProofForm(request: Request, boundary: string, signal?: AbortSignal): Promise<ProofForm>;
export function readProofForm(request: Request, boundary: string, signal: AbortSignal, withFile: false): Promise<Omit<ProofForm, "bytes">>;
export async function readProofForm(request: Request, boundary: string, signal?: AbortSignal, withFile = true): Promise<ProofForm | Omit<ProofForm, "bytes">> {
  signal?.throwIfAborted();
  const bodyLimit = withFile ? P6_MULTIPART_BODY_LIMIT : 8192;
  const declared = request.headers.get("Content-Length");
  if (declared !== null && (!/^\d{1,10}$/u.test(declared) || Number(declared) > bodyLimit)) throw new ProofHttpError(413, "payload_too_large");
  if (request.body === null) throw new ProofHttpError(400);
  const reader = request.body.getReader();
  const parser = new MultipartParser(boundary, {
    maxHeaderSize: 1024, maxFileSize: P6_MAX_PROOF_BYTES,
    maxParts: withFile ? 3 : 2, maxTotalSize: withFile ? P6_MAX_PROOF_BYTES + 4096 + 2048 : 6144,
  });
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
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
      if (name === undefined || !(withFile ? ["proof", "capability", "turnstile_token"] : ["capability", "turnstile_token"]).includes(name) || parts.has(name)) throw new ProofHttpError(400);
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
      signal?.throwIfAborted();
      const next = await reader.read();
      signal?.throwIfAborted();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > bodyLimit) throw new ProofHttpError(413, "payload_too_large");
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
    if (parts.size !== (withFile ? 3 : 2)) throw new ProofHttpError(400);
    const capability = parts.get("capability")!.text;
    const turnstileToken = parts.get("turnstile_token")!.text;
    if (!/^[a-z0-9_.-]{1,4096}$/iu.test(capability) || !/^[!-~]{1,2048}$/u.test(turnstileToken)) throw new ProofHttpError(400);
    finished = true;
    return { capability, turnstileToken, ...(withFile ? { bytes: parts.get("proof")!.bytes } : {}) };
  } catch (error) {
    if (error instanceof ProofHttpError) throw error;
    throw new ProofHttpError(400);
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (!finished) cancel();
    reader.releaseLock();
  }
}
