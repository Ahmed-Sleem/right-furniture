import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import type { AdminShellRequestHandler } from "../security/admin-shell.js";
import type { AdminSecurityConfigInput } from "../security/admin-security.js";
import {
  createP4AdminRequestHandler,
  type P4AdminHandlerDependencies,
  type P4AdminHandlerOptions,
} from "../workflows/p4-admin.js";
import {
  createP4PublicRequestHandler,
  type P4PublicHandlerDependencies,
  type P4PublicRequestHandler,
} from "../workflows/p4-public.js";
import type { P4WorkflowConfigInput } from "../workflows/p4-config.js";

function unavailable(request: Request): Response {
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

/** Explicit Worker test seam only; it is not imported by the public Worker entrypoint. */
export async function handleWorkerP4PublicRequest(
  request: Request,
  workflowConfig: P4WorkflowConfigInput,
  dependencies: P4PublicHandlerDependencies,
): Promise<Response> {
  try {
    return await createP4PublicRequestHandler(workflowConfig, dependencies)(request);
  } catch {
    return unavailable(request);
  }
}

/** Explicit Worker test seam only; it is not imported by the public Worker entrypoint. */
export async function handleWorkerP4AdminRequest(
  request: Request,
  adminConfig: AdminSecurityConfigInput,
  workflowConfig: P4WorkflowConfigInput,
  dependencies: P4AdminHandlerDependencies,
  options: P4AdminHandlerOptions = {},
): Promise<Response> {
  try {
    return await createP4AdminRequestHandler(adminConfig, workflowConfig, dependencies, options)(request);
  } catch {
    return unavailable(request);
  }
}

export type P4WorkerRequestHandler = P4PublicRequestHandler | AdminShellRequestHandler;
