import { createProtectedAdminRequestHandler, createRequestAuthenticatedAdminRequestHandler, type RequestAuthenticatedAdminShellOptions, type AdminRouteRegistrar, type AdminShellOptions, type AdminShellRequestHandler } from "../security/admin-shell.js";
import type { AdminHostSecurityConfigInput, AdminSecurityConfigInput } from "../security/admin-security.js";
import { ADMIN_SITE_ROOT, validatedAdminSiteBundle, type AdminSiteBundle } from "./contract.js";

function documentHtml(bundle: AdminSiteBundle): string {
  // Both paths passed the exact fingerprint allowlist. No request, actor, token or record enters this document.
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RIGHT FURNITURE — Staff workspace</title><link rel="stylesheet" href="${bundle.style.path}"><script src="${bundle.script.path}" defer></script></head><body><header><strong>RIGHT FURNITURE</strong><span>Staff workspace</span></header><div id="rf-admin-app"><p>The staff workspace is starting. If this message remains, reload this page or contact the owner.</p><a href="${ADMIN_SITE_ROOT}">Reload workspace</a></div><noscript>JavaScript is required for staff operations. Enable JavaScript and reload this page.</noscript></body></html>`;
}

/** Every HTML/JS/CSS read reuses P3 host/Access/logging. Not a public asset provider or filesystem router. */
export function createAdminSiteRequestHandler(config: AdminSecurityConfigInput, options: AdminShellOptions, input: AdminSiteBundle): AdminShellRequestHandler {
  return createSiteRoutes(input, routes => createProtectedAdminRequestHandler(config, options, routes, "workspace"));
}

/** Every code/document read must resolve the explicitly selected staff session again. */
export function createRequestAuthenticatedAdminSiteRequestHandler(config: AdminHostSecurityConfigInput,
  options: RequestAuthenticatedAdminShellOptions, input: AdminSiteBundle): AdminShellRequestHandler {
  return createSiteRoutes(input, routes => createRequestAuthenticatedAdminRequestHandler(config, options, routes, "workspace"));
}

function createSiteRoutes(input: AdminSiteBundle, protect: (routes: AdminRouteRegistrar) => AdminShellRequestHandler): AdminShellRequestHandler {
  const bundle = validatedAdminSiteBundle(input);
  const html = documentHtml(bundle);
  return protect((app) => {
    app.all("*", (context) => {
      const request = context.req.raw; const url = new URL(request.url);
      if ((request.method !== "GET" && request.method !== "HEAD") || url.search !== "") return context.notFound();
      let body: string; let type: string;
      if (url.pathname === ADMIN_SITE_ROOT) { body = html; type = "text/html; charset=utf-8"; }
      else if (url.pathname === bundle.script.path) { body = bundle.script.body; type = "text/javascript; charset=utf-8"; }
      else if (url.pathname === bundle.style.path) { body = bundle.style.body; type = "text/css; charset=utf-8"; }
      else return context.notFound();
      return new Response(request.method === "HEAD" ? null : body, { headers: { "Content-Type": type } });
    });
  });
}
