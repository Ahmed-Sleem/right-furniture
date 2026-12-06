import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import type { AdminSecurityConfigInput } from "../security/admin-security.js";
import type { AdminShellRequestHandler } from "../security/admin-shell.js";
import {
  createP6AdminRequestHandler,
  type P6AdminHandlerDependencies,
  type P6AdminHandlerOptions,
} from "../workflows/p6-admin.js";

function unavailable(request: Request): Response {
  const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
  return Response.json(safeErrorEnvelope("service_unavailable", "The service is not configured for this environment.", requestId), {
    status: 503,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Request-ID": requestId },
  });
}

/** Explicit Worker test seam only; it is not imported by the public Worker entrypoint. */
export async function handleWorkerP6AdminRequest(
  request: Request,
  adminConfig: AdminSecurityConfigInput,
  dependencies: P6AdminHandlerDependencies,
  options: P6AdminHandlerOptions = {},
): Promise<Response> {
  try {
    return await createP6AdminRequestHandler(adminConfig, dependencies, options)(request);
  } catch {
    return unavailable(request);
  }
}

export type P6WorkerRequestHandler = AdminShellRequestHandler;
