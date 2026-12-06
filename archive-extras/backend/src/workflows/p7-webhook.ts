import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import { assertP7RouteManifestIsUnactivated } from "../routes.js";
import type { P7WorkflowConfig } from "./p7-config.js";
import type { P7PaymobCallbackVerifier } from "./p7-paymob.js";
import type { P7PaymobRepository } from "./p7-repository.js";

export type P7WebhookRequestHandler = (request: Request) => Promise<Response>;

function response(code: SafeErrorCode, status: number, requestId: string): Response {
  return Response.json(safeErrorEnvelope(code, "The callback could not be accepted.", requestId), {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Request-ID": requestId },
  });
}

async function boundedJson(request: Request, limit: number): Promise<unknown | undefined> {
  const length = request.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) > limit)) return undefined;
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > limit) return undefined;
  try { return JSON.parse(body) as unknown; } catch { return undefined; }
}

/**
 * Explicit synthetic callback seam. It is not a foundation Worker route, does
 * not accept browser authentication, and must not be deployed before P0b.
 */
export function createP7PaymobWebhookHandler(
  config: P7WorkflowConfig,
  verifier: P7PaymobCallbackVerifier,
  repository: P7PaymobRepository,
): P7WebhookRequestHandler {
  assertP7RouteManifestIsUnactivated();
  return async (request) => {
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    if (request.method !== "POST" || request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
      return response("not_found", 404, requestId);
    }
    const payload = await boundedJson(request, config.callbackBodyLimitBytes);
    if (payload === undefined) return response("bad_request", 400, requestId);
    const hmacValues = new URL(request.url).searchParams.getAll("hmac");
    const verified = await verifier.verify(payload, hmacValues.length === 1 ? hmacValues[0] : undefined);
    if (!verified.valid) {
      await repository.recordInvalidCallback(verified.payloadDigest);
      return response("unauthorized", 401, requestId);
    }
    try {
      const result = await repository.applyVerifiedCallback(verified.value, requestId);
      return Response.json({ data: { accepted: result.outcome !== undefined, replayed: result.replayed }, request_id: requestId }, {
        status: 200,
        headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Request-ID": requestId },
      });
    } catch {
      return response("unprocessable_entity", 422, requestId);
    }
  };
}
