import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import {
  createAdminShellRequestHandler,
  type AdminShellOptions,
} from "../security/admin-shell.js";
import type { AdminSecurityConfigInput } from "../security/admin-security.js";

/**
 * Worker Fetch seam for P3. It is exported but deliberately not mounted in the
 * current Worker default export, so no admin route becomes public before P0b.
 */
export async function handleWorkerAdminShellRequest(
  request: Request,
  config: AdminSecurityConfigInput,
  options: AdminShellOptions = {},
): Promise<Response> {
  try {
    return await createAdminShellRequestHandler(config, options)(request);
  } catch {
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    return Response.json(
      safeErrorEnvelope("service_unavailable", "The service is not configured for this environment.", requestId),
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "X-Request-ID": requestId,
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
}
