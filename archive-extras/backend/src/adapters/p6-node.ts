import type { AdminSecurityConfigInput } from "../security/admin-security.js";
import type { AdminShellRequestHandler } from "../security/admin-shell.js";
import {
  createP6AdminRequestHandler,
  type P6AdminHandlerDependencies,
  type P6AdminHandlerOptions,
} from "../workflows/p6-admin.js";

/** Node Fetch seam for local P6 tests. It starts no listener and mounts no route. */
export function createNodeP6AdminHandler(
  adminConfig: AdminSecurityConfigInput,
  dependencies: P6AdminHandlerDependencies,
  options: P6AdminHandlerOptions = {},
): AdminShellRequestHandler {
  return createP6AdminRequestHandler(adminConfig, dependencies, options);
}
