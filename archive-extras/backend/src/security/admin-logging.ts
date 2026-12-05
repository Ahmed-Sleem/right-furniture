import type { AdminIdentity } from "./admin-security.js";

export type AdminLogErrorCategory = "access_denied" | "unexpected_host" | "internal_error";

export interface SafeAdminRequestLogRecord {
  readonly requestId: string;
  readonly route: string;
  readonly method: string;
  readonly status: number;
  readonly durationMs: number;
  readonly actorId?: string;
  readonly errorCategory?: AdminLogErrorCategory;
}

/**
 * Produces the only admin log shape used by P3. Query strings, headers,
 * cookies, assertion tokens, email, and request bodies are excluded by design.
 */
export function createSafeAdminRequestLogRecord(input: {
  readonly request: Request;
  readonly requestId: string;
  readonly status: number;
  readonly durationMs: number;
  readonly actor?: AdminIdentity;
  readonly errorCategory?: AdminLogErrorCategory;
}): SafeAdminRequestLogRecord {
  const url = new URL(input.request.url);
  return {
    requestId: input.requestId,
    route: url.pathname,
    method: input.request.method,
    status: input.status,
    durationMs: Math.max(0, Math.trunc(input.durationMs)),
    ...(input.actor === undefined ? {} : { actorId: input.actor.actorId }),
    ...(input.errorCategory === undefined ? {} : { errorCategory: input.errorCategory }),
  };
}
