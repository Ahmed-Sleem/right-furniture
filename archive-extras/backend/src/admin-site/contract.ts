/** Protected, code-only assets. Never include these in the public static asset directory. */
export const ADMIN_SITE_ROOT = "/staff/";
export const ADMIN_SITE_ASSET_PREFIX = `${ADMIN_SITE_ROOT}assets/`;
export const ADMIN_SITE_JS_LIMIT = 192 * 1024;
export const ADMIN_SITE_GZIP_LIMIT = 64 * 1024;
export const ADMIN_SITE_CSS_LIMIT = 12 * 1024;
export interface AdminSiteBundle {
  readonly script: { readonly path: string; readonly body: string };
  readonly style: { readonly path: string; readonly body: string };
}

/** Reserve even encoded/case/backslash aliases from the public static fallback; serve only canonical paths. */
export function isAdminSitePath(pathname: string): boolean {
  let path = pathname;
  try { path = decodeURIComponent(path); } catch { /* Malformed aliases never identify a generated private asset. */ }
  path = path.replaceAll("\\", "/").toLowerCase();
  return path === ADMIN_SITE_ROOT.slice(0, -1) || path.startsWith(ADMIN_SITE_ROOT);
}

export function validatedAdminSiteBundle(bundle: AdminSiteBundle): AdminSiteBundle {
  const encoder = new TextEncoder();
  if (bundle === null || typeof bundle !== "object") throw new Error("A complete staff build is required.");
  for (const [asset, extension, limit] of [[bundle.script, "js", ADMIN_SITE_JS_LIMIT], [bundle.style, "css", ADMIN_SITE_CSS_LIMIT]] as const) {
    if (asset === null || typeof asset !== "object" || typeof asset.body !== "string" || asset.body.length === 0
      || encoder.encode(asset.body).byteLength > limit || typeof asset.path !== "string"
      || !new RegExp(`^${ADMIN_SITE_ASSET_PREFIX}app-[a-f0-9]{64}\\.${extension}$`, "u").test(asset.path)) throw new Error("The staff build is not valid.");
  }
  // Copy only the two allowed immutable code strings; caller mutation must not change serving after validation.
  return Object.freeze({ script: Object.freeze({ path: bundle.script.path, body: bundle.script.body }), style: Object.freeze({ path: bundle.style.path, body: bundle.style.body }) });
}
