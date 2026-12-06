import {
  createAdminShellRequestHandler,
  type AdminShellOptions,
  type AdminShellRequestHandler,
} from "../security/admin-shell.js";
import type { AdminSecurityConfigInput } from "../security/admin-security.js";

/** Node Fetch seam for the unmounted P3 protected admin shell; it starts no listener. */
export function createNodeAdminShellHandler(
  config: AdminSecurityConfigInput,
  options: AdminShellOptions = {},
): AdminShellRequestHandler {
  return createAdminShellRequestHandler(config, options);
}
