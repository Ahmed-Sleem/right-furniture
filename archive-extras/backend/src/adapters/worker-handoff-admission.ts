/** Hidden Cloudflare network-ingress handoff limiter. Approximate per-location, NOT strict worldwide accounting. */
import { isExactHttpsHostRequest, normalizeExpectedDnsHost } from "../http-host.js";
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import type { WorkerRateLimitBinding } from "../worker-configuration.js";
import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION,
  type TelegramHandoffPublicDependencies, type TelegramHandoffStaffDependencies } from "../workflows/telegram-handoff-http.js";

export const HANDOFF_ADMISSION_WAIT_MS = 1000;
export interface WorkerHandoffAdmissionBindings {
  readonly publicAggregate: WorkerRateLimitBinding;
  readonly publicClient: WorkerRateLimitBinding;
  readonly staffAggregate: WorkerRateLimitBinding;
  readonly staffActor: WorkerRateLimitBinding;
}
const unavailable = () => new Error("Handoff admission is unavailable.");
const encoder = new TextEncoder();

/** WHATWG URL validates/canonicalizes IPv6; IPv4 is strict decimal, not URL's legacy octal/short-IP syntax.
 * IPv6 /64 grouping limits easy suffix rotation; shared-network fairness must be accepted before exposure. */
function networkIdentity(address: string): string {
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/u.test(address)) {
    if (!address.split(".").every((v) => Number(v) <= 255 && String(Number(v)) === v)) throw unavailable();
    return `v4:${address}`;
  }
  if (address.length > 45 || !/^[a-f0-9:.]+$/iu.test(address) || !address.includes(":")) throw unavailable();
  let host: string;
  try { host = new URL(`https://[${address}]/`).hostname; } catch { throw unavailable(); }
  // Cloudflare's shared cross-zone Worker address is not an end-user identity.
  if (host === "[2a06:98c0:3600::103]") throw unavailable();
  const mapped = /^\[::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})\]$/u.exec(host);
  if (mapped) {
    const a = parseInt(mapped[1]!, 16); const b = parseInt(mapped[2]!, 16);
    return `v4:${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  const [left, right] = host.slice(1, -1).split("::");
  const start = left ? left.split(":") : []; const end = right ? right.split(":") : [];
  const groups = right === undefined ? start : [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end];
  return `v6:${groups.slice(0, 4).map((v) => v.padStart(4, "0")).join(":")}/64`;
}
/** Only ORIGINAL incoming Worker Fetch requests are supported. cf metadata is runtime context, NOT cryptographic attestation.
 * Never call behind an arbitrary Node proxy or pass a caller-constructed/cloned/internal-service request here. */
function trustedClient(request: Request, host: string): string {
  const cf: unknown = (request as Request & { readonly cf?: unknown }).cf;
  if (!isExactHttpsHostRequest(request, host) || !cf || typeof cf !== "object" || Array.isArray(cf)
    || !("colo" in cf) || typeof cf.colo !== "string" || !/^[A-Z]{3}$/u.test(cf.colo)) throw unavailable();
  // Unsupported Worker/service subrequests and Pseudo IPv4 modes fail closed rather than trusting spoofable alternate identities.
  for (const header of ["CF-Worker", "CF-EW-Via", "X-Real-IP", "CF-Connecting-IPv6", "CF-Pseudo-IPv4"]) {
    if (request.headers.has(header)) throw unavailable();
  }
  const address = request.headers.get("CF-Connecting-IP");
  if (!address || address.length > 45) throw unavailable();
  return networkIdentity(address);
}

export async function createWorkerHandoffAdmission(input: {
  readonly publicHost: string;
  /** Existing >=256bit server signing material, snapshotted and HKDF-separated; no new secret binding/write is performed. */
  readonly keyMaterial: Uint8Array;
  readonly bindings: WorkerHandoffAdmissionBindings;
}): Promise<{ readonly public: TelegramHandoffPublicDependencies["admission"]; readonly staff: TelegramHandoffStaffDependencies["admission"] }> {
  const host = normalizeExpectedDnsHost(input.publicHost, "handoff public host");
  if (!(input.keyMaterial instanceof Uint8Array) || input.keyMaterial.byteLength < 32 || input.keyMaterial.byteLength > 64) throw unavailable();
  const captured = {} as Record<keyof WorkerHandoffAdmissionBindings, WorkerRateLimitBinding["limit"]>;
  for (const name of ["publicAggregate", "publicClient", "staffAggregate", "staffActor"] as const) {
    const binding = input.bindings?.[name];
    if (typeof binding?.limit !== "function") throw unavailable();
    captured[name] = binding.limit.bind(binding);
  }
  const material = await crypto.subtle.importKey("raw", new Uint8Array(input.keyMaterial), "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: encoder.encode("rf:handoff-admission:v1"), info: encoder.encode(host) },
    material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
  async function opaque(purpose: "client" | "staff", identity: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${purpose}:${identity}`)));
    signal.throwIfAborted();
    return [...digest].map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  function requireAction(action: string): void {
    if (action !== TELEGRAM_HANDOFF_CREATE_ACTION && action !== TELEGRAM_HANDOFF_REDEEM_ACTION) throw unavailable();
  }
  async function limit(name: keyof WorkerHandoffAdmissionBindings, bucket: string, signal: AbortSignal): Promise<boolean> {
    try {
      return await withinReceiptLifetime(signal, async (local) => {
        local.throwIfAborted();
        const result = await captured[name]({ key: `rf:handoff:v1:${host}:${bucket}` });
        local.throwIfAborted();
        if (typeof result?.success !== "boolean") throw unavailable();
        return result.success;
      }, HANDOFF_ADMISSION_WAIT_MS);
    } catch { throw unavailable(); }
  }
  return {
    public: {
      global: async ({ action, signal }) => { requireAction(action); return await limit("publicAggregate", `${action}:all`, signal); },
      client: async ({ action, request, signal }) => {
        requireAction(action); signal.throwIfAborted();
        const identity = trustedClient(request, host);
        return await limit("publicClient", `${action}:client:${await opaque("client", identity, signal)}`, signal);
      },
    },
    staff: { consume: async ({ actorId, signal }) => {
      // Identity MUST come from verified staff middleware, not a browser field. Preserve opaque Unicode IDs without normalization aliases.
      if (typeof actorId !== "string" || actorId.length < 1 || actorId.length > 256 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(actorId)) throw unavailable();
      if (!await limit("staffAggregate", "staff:all", signal)) return false;
      return await limit("staffActor", `staff:actor:${await opaque("staff", actorId, signal)}`, signal);
    } },
  };
}
