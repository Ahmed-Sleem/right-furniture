/** Explicit, unmounted provider preparation. No default configuration or provider/network activation on import. */
import { TurnstileCheckoutVerification, validateCheckoutVerificationConfig, type CheckoutTurnstileApi, type CheckoutVerificationConfig } from "./verification.js";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LOAD_TIMEOUT_MS = 15_000;
const unavailable = () => new Error("Security verification is unavailable.");
interface ReadyApi extends CheckoutTurnstileApi { ready(callback: () => void): void }
interface PublicConfig extends CheckoutVerificationConfig { readonly enabled: true; readonly publicOrigin: string }
interface LoadState { readonly result: Promise<ReadyApi>; retired: boolean }
const loads = new WeakMap<Document, LoadState>();

function configuration(document: Document, input: unknown): PublicConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw unavailable();
  const config = input as PublicConfig;
  if (Object.keys(config).sort().join(",") !== "enabled,orderAction,publicOrigin,sitekey" || config.enabled !== true || typeof config.publicOrigin !== "string") throw unavailable();
  let origin: URL;
  try { origin = new URL(config.publicOrigin); } catch { throw unavailable(); }
  if (origin.protocol !== "https:" || origin.origin !== config.publicOrigin || document.location.origin !== config.publicOrigin) throw unavailable();
  return Object.freeze({ ...validateCheckoutVerificationConfig(config), enabled: true, publicOrigin: config.publicOrigin });
}
function provider(window: Window): ReadyApi | undefined {
  try {
    const api = (window as Window & { turnstile?: ReadyApi }).turnstile;
    return api && [api.ready, api.render, api.getResponse, api.remove].every((method) => typeof method === "function") ? api : undefined;
  } catch { return undefined; }
}
function load(document: Document): LoadState {
  const existing = loads.get(document);
  if (existing) return existing;
  const window = document.defaultView!;
  // Publish ownership before append or provider callbacks can reenter preparation.
  let resolve!: (api: ReadyApi) => void; let reject!: (error: Error) => void;
  const result = new Promise<ReadyApi>((yes, no) => { resolve = yes; reject = no; });
  const owned: LoadState = { result, retired: false }; loads.set(document, owned);
  let script: HTMLScriptElement | undefined; let timer: number | undefined; let settled = false;
  const clean = () => {
    if (timer !== undefined) window.clearTimeout(timer); timer = undefined;
    script?.removeEventListener("load", loaded); script?.removeEventListener("error", failed);
  };
  const failed = () => {
    owned.retired = true; clean(); script?.remove(); window.removeEventListener("pagehide", failed);
    if (!settled) { settled = true; reject(unavailable()); }
  };
  const loaded = () => {
    if (settled || owned.retired) return;
    const api = provider(window);
    if (!api) { failed(); return; }
    try {
      api.ready(() => {
        if (settled || owned.retired) return;
        if (provider(window) !== api) { failed(); return; }
        settled = true; clean(); resolve(api);
      });
    } catch { failed(); }
  };
  window.addEventListener("pagehide", failed);
  try {
    // Unknown script/global ownership cannot safely be reused or replaced after a late network execution.
    if ((window as Window & { turnstile?: unknown }).turnstile !== undefined || [...document.scripts].some((item) => {
      try { return new URL(item.src).hostname === "challenges.cloudflare.com"; } catch { return false; }
    })) throw unavailable();
    script = document.createElement("script"); script.src = SCRIPT_URL; script.async = true; script.defer = true;
    script.addEventListener("load", loaded, { once: true }); script.addEventListener("error", failed, { once: true });
    timer = window.setTimeout(failed, LOAD_TIMEOUT_MS);
    document.head.append(script);
  } catch { failed(); }
  return owned;
}

/** Caller cancellation retires only its waiter; a shared document load is terminal on failure until reload. */
export async function prepareCheckoutVerification(document: Document, input: unknown, signal?: AbortSignal): Promise<TurnstileCheckoutVerification> {
  let config: PublicConfig;
  try { config = configuration(document, input); } catch { throw unavailable(); }
  const active = () => !signal?.aborted && !!document.defaultView && document.isConnected && !document.hidden && document.location.origin === config.publicOrigin;
  if (!active()) throw unavailable();
  const state = load(document);
  const api = await new Promise<ReadyApi>((resolve, reject) => {
    const abort = () => { signal?.removeEventListener("abort", abort); reject(unavailable()); };
    signal?.addEventListener("abort", abort, { once: true });
    state.result.then((value) => { signal?.removeEventListener("abort", abort); resolve(value); }, () => { signal?.removeEventListener("abort", abort); reject(unavailable()); });
    if (signal?.aborted) abort();
  });
  if (state.retired || !active()) throw unavailable();
  if (provider(document.defaultView!) !== api) { state.retired = true; throw unavailable(); }
  return new TurnstileCheckoutVerification(api, config);
}
