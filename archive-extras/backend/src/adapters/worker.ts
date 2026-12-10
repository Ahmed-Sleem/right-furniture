import {
  createApplicationRequestHandler,
  type ApplicationCompositionDependencies,
} from "../composition.js";
import { validateFoundationConfig, type FoundationConfigSource } from "../config.js";
import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";

export type WorkerFoundationBindings = FoundationConfigSource;

/**
 * Explicit Worker test seam. L1 accepts dependencies only as a caller-provided
 * value; it never reads a database, provider, static asset, or hidden global.
 */
export async function handleWorkerApplicationRequest(
  request: Request,
  bindings: WorkerFoundationBindings,
  dependencies: ApplicationCompositionDependencies = {},
): Promise<Response> {
  try {
    return await createApplicationRequestHandler(validateFoundationConfig(bindings), dependencies)(request);
  } catch {
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    return Response.json(
      safeErrorEnvelope("service_unavailable", "The service is not configured for this environment.", requestId),
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Request-ID": requestId,
        },
      },
    );
  }
}

/**
 * Cloudflare Worker default seam. The P1-only bindings supply no business
 * capabilities, so all known business routes remain generically unavailable
 * until a test intentionally injects a complete local/synthetic bundle.
 */
export async function handleWorkerFoundationRequest(
  request: Request,
  bindings: WorkerFoundationBindings,
): Promise<Response> {
  return await handleWorkerApplicationRequest(request, bindings);
}

export default {
  fetch(request: Request, bindings: WorkerFoundationBindings): Promise<Response> {
    return handleWorkerFoundationRequest(request, bindings);
  },
};
