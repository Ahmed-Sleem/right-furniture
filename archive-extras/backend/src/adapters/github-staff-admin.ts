/** Hidden leader wiring for reviewed B auth + the shared protected staff boundary.
 * No active Worker import, business store, static fallback, env discovery, schema application or UI. */
import { validateStaffAuthConfig, type StaffAuthConfigInput } from "../parallel/agent-b-auth/config.js";
import { createStaffAuthRequestHandler, type StaffAuthHandlerOptions } from "../parallel/agent-b-auth/handlers.js";
import { createStaffSessionIdentityPort } from "../parallel/agent-b-auth/identity-port.js";
import { STAFF_AUTH_CALLBACK_PATH, STAFF_AUTH_LOGIN_PATH, STAFF_AUTH_LOGOUT_PATH } from "../parallel/agent-b-auth/protocol.js";
import type { StaffAuthStore } from "../parallel/agent-b-auth/store.js";
import { createRequestAuthenticatedAdminShellRequestHandler, type AdminRouteRegistrar, type AdminShellRequestHandler } from "../security/admin-shell.js";

export interface GithubStaffAdminBoundaryOptions extends StaffAuthHandlerOptions {
  readonly csrfTokenFactory?: () => string;
  /** Trusted server route registration only; each business mutation still owns shared CSRF/domain/revision checks. */
  readonly registerRoutes?: AdminRouteRegistrar;
}

export function createGithubStaffAdminBoundary(configInput: StaffAuthConfigInput, store: StaffAuthStore,
  options: GithubStaffAdminBoundaryOptions = {}): AdminShellRequestHandler {
  // Validate every component before returning any handler; never substitute an Access/static handler on failure.
  const config = validateStaffAuthConfig(configInput);
  const auth = createStaffAuthRequestHandler(configInput, store, options);
  const identityPort = createStaffSessionIdentityPort(store, config);
  const protectedStaff = createRequestAuthenticatedAdminShellRequestHandler({ expectedAdminHost: config.expectedAdminHost }, {
    identityPort,
    ...(options.csrfTokenFactory === undefined ? {} : { csrfTokenFactory: options.csrfTokenFactory }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.onSafeRequestLog === undefined ? {} : { onSafeRequestLog: options.onSafeRequestLog }),
  }, options.registerRoutes);
  const authPaths = new Set<string>([STAFF_AUTH_LOGIN_PATH, STAFF_AUTH_CALLBACK_PATH, STAFF_AUTH_LOGOUT_PATH]);
  return async (request) => await (authPaths.has(new URL(request.url).pathname) ? auth(request) : protectedStaff(request));
}
