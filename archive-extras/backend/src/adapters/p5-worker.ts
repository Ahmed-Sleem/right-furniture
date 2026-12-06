import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import type { AdminSecurityConfigInput } from "../security/admin-security.js";
import type { AdminShellRequestHandler } from "../security/admin-shell.js";
import {
  createP5AdminRequestHandler,
  type P5AdminHandlerDependencies,
  type P5AdminHandlerOptions,
} from "../workflows/p5-admin.js";
import type { P5WorkflowConfigInput } from "../workflows/p5-config.js";
import {
  createP5PublicRequestHandler,
  type P5PublicHandlerDependencies,
  type P5PublicRequestHandler,
} from "../workflows/p5-public.js";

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
export async function handleWorkerP5PublicRequest(
  request: Request,
  workflowConfig: P5WorkflowConfigInput,
  dependencies: P5PublicHandlerDependencies,
): Promise<Response> {
  try {
    return await createP5PublicRequestHandler(workflowConfig, dependencies)(request);
  } catch {
    return unavailable(request);
  }
}

/** Explicit Worker test seam only; it is not imported by the public Worker entrypoint. */
export async function handleWorkerP5AdminRequest(
  request: Request,
  adminConfig: AdminSecurityConfigInput,
  workflowConfig: P5WorkflowConfigInput,
  dependencies: P5AdminHandlerDependencies,
  options: P5AdminHandlerOptions = {},
): Promise<Response> {
  try {
    return await createP5AdminRequestHandler(adminConfig, workflowConfig, dependencies, options)(request);
  } catch {
    return unavailable(request);
  }
}

export type P5WorkerRequestHandler = P5PublicRequestHandler | AdminShellRequestHandler;
