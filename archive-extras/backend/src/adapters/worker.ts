import { createFoundationRequestHandler } from "../app.js";
import { validateFoundationConfig, type FoundationConfigSource } from "../config.js";
import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";

export type WorkerFoundationBindings = FoundationConfigSource;

/**
 * Cloudflare Worker adapter seam. P1 supports only safe local/test bindings;
 * invalid or live-looking configuration returns a generic fail-closed response.
 */
export async function handleWorkerFoundationRequest(
  request: Request,
  bindings: WorkerFoundationBindings,
): Promise<Response> {
  try {
    return await createFoundationRequestHandler(validateFoundationConfig(bindings))(request);
  } catch {
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    return Response.json(
      safeErrorEnvelope("service_unavailable", "The service is not configured for this environment.", requestId),
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "X-Request-ID": requestId,
        },
      },
    );
  }
}

export default {
  fetch(request: Request, bindings: WorkerFoundationBindings): Promise<Response> {
    return handleWorkerFoundationRequest(request, bindings);
  },
};
