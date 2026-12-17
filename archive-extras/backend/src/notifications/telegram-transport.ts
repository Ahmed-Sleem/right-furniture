/** Small server-only Bot API adapter. No SDK, polling, ambient secrets, logging or automatic retries. */
import { P6_MAX_PROOF_BYTES } from "../workflows/p6-image.js"; // Reuse byte ceiling only; never invoke image validation.
export const TELEGRAM_LIMITS = Object.freeze({ text: 4096, caption: 1024, fileBytes: P6_MAX_PROOF_BYTES,
  responseBytes: 64 * 1024, timeoutMs: 20_000 });

export type TelegramOutcome =
  | { readonly kind: "accepted"; readonly messageId: number; readonly fileId?: string }
  | { readonly kind: "rejected"; readonly reason: "permission" | "request" | "migration" | "rate_limit"; readonly retryAfterSeconds?: number }
  | { readonly kind: "unknown" };
export interface TelegramSender {
  readonly destination: string;
  sendText(text: string, signal?: AbortSignal): Promise<TelegramOutcome>;
  sendDocument(bytes: Uint8Array, caption: string, signal?: AbortSignal): Promise<TelegramOutcome>;
}
export type TelegramFetch = (url: string, init: RequestInit) => Promise<Response>;
const invalid = () => new Error("Telegram configuration or payload is invalid.");
function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Limits UTF-16 units conservatively, never cuts a surrogate pair, never silently drops text. */
export function splitTelegramText(text: string, limit: number = TELEGRAM_LIMITS.text): readonly string[] {
  if (!Number.isInteger(limit) || limit < 2 || limit > TELEGRAM_LIMITS.text || !text.length || text.length > 128_000
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) throw invalid();
  const parts: string[] = [];
  let part = "";
  for (const character of text) {
    if (part.length + character.length > limit) { parts.push(part); part = ""; }
    part += character;
  }
  if (part) parts.push(part);
  return parts;
}

export function telegramDestination(chatId: string): string {
  if (!/^-[1-9]\d{0,15}$/u.test(chatId) || !Number.isSafeInteger(Number(chatId))) throw invalid();
  return chatId;
}

/** Explicit binding injection only. Destination restricted to a numeric private group/supergroup. */
export function createTelegramSender(config: { readonly botToken: string; readonly chatId: string },
  fetcher: TelegramFetch = fetch, timeoutMs: number = TELEGRAM_LIMITS.timeoutMs): TelegramSender {
  const token = config.botToken; const chatId = config.chatId;
  telegramDestination(chatId);
  if (!/^\d{5,20}:[A-Za-z0-9_-]{20,128}$/u.test(token)
    || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw invalid();
  async function send(method: "sendMessage" | "sendDocument", body: BodyInit, document: boolean, parent?: AbortSignal, expectedText?: string): Promise<TelegramOutcome> {
    if (parent?.aborted) return { kind: "unknown" };
    const controller = new AbortController();
    const abort = () => controller.abort();
    parent?.addEventListener("abort", abort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The race also bounds a broken injected fetch/reader that ignores AbortSignal.
    const cancelled = new Promise<TelegramOutcome>((resolve) => {
      controller.signal.addEventListener("abort", () => resolve({ kind: "unknown" }), { once: true });
      timer = setTimeout(abort, timeoutMs);
    });
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      return await Promise.race([cancelled, (async (): Promise<TelegramOutcome> => {
        const response = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
          method: "POST", body, redirect: "error", signal: controller.signal,
          ...(document ? {} : { headers: { "Content-Type": "application/json" } }),
        });
        if (controller.signal.aborted || response.redirected || !response.body) {
          if (response.body) void response.body.cancel().catch(() => {});
          return { kind: "unknown" };
        }
        const length = response.headers.get("Content-Length");
        if (length !== null && (!/^\d+$/u.test(length) || Number(length) > TELEGRAM_LIMITS.responseBytes)) {
          void response.body.cancel().catch(() => {});
          return { kind: "unknown" };
        }
        reader = response.body.getReader();
        const chunks: Uint8Array[] = []; let size = 0;
        while (true) {
          const next = await reader.read();
          if (controller.signal.aborted) return { kind: "unknown" };
          if (next.done) break;
          size += next.value.byteLength;
          if (size > TELEGRAM_LIMITS.responseBytes) return { kind: "unknown" };
          chunks.push(next.value);
        }
        const bytes = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        const payload = record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
        if (!payload || response.status >= 500) return { kind: "unknown" };
        if (payload.ok === false) {
          const parameters = record(payload.parameters);
          if (parameters?.migrate_to_chat_id !== undefined) return { kind: "rejected", reason: "migration" };
          const retry = parameters?.retry_after;
          if (payload.error_code === 429 && Number.isSafeInteger(retry) && (retry as number) > 0 && (retry as number) <= 86_400) {
            return { kind: "rejected", reason: "rate_limit", retryAfterSeconds: retry as number };
          }
          if ([401, 403].includes(payload.error_code as number)) return { kind: "rejected", reason: "permission" };
          if (payload.error_code === 400) return { kind: "rejected", reason: "request" };
          return { kind: "unknown" };
        }
        if (!response.ok || payload.ok !== true) return { kind: "unknown" };
        const result = record(payload.result); const chat = record(result?.chat); const file = record(result?.document);
        if (!result || !chat || String(chat.id) !== chatId || !Number.isSafeInteger(chat.id)
          || !Number.isSafeInteger(result.message_id) || (result.message_id as number) <= 0) return { kind: "unknown" };
        if (!document && result.text !== expectedText) return { kind: "unknown" };
        if (document && (!file || typeof file.file_id !== "string" || !/^[A-Za-z0-9_-]{1,512}$/u.test(file.file_id))) return { kind: "unknown" };
        return { kind: "accepted", messageId: result.message_id as number,
          ...(document ? { fileId: file!.file_id as string } : {}) };
      })()]);
    } catch {
      // Never preserve an upstream exception/cause/description: its URL contains the bot token.
      return { kind: "unknown" };
    } finally {
      clearTimeout(timer); parent?.removeEventListener("abort", abort); controller.abort();
      // Do not let a stalled provider-controlled cancellation extend the invocation deadline.
      if (reader) void reader.cancel().catch(() => {});
    }
  }
  return Object.freeze({
    destination: chatId,
    async sendText(text: string, signal?: AbortSignal) {
      if (!text.length || text.length > TELEGRAM_LIMITS.text || splitTelegramText(text).length !== 1) throw invalid();
      return await send("sendMessage", JSON.stringify({ chat_id: chatId, text, allow_paid_broadcast: false,
        link_preview_options: { is_disabled: true } }), false, signal, text);
    },
    async sendDocument(bytes: Uint8Array, caption: string, signal?: AbortSignal) {
      if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > TELEGRAM_LIMITS.fileBytes
        || !caption.length || caption.length > TELEGRAM_LIMITS.caption || splitTelegramText(caption).length !== 1) throw invalid();
      const body = new FormData();
      body.set("chat_id", chatId); body.set("caption", caption); body.set("allow_paid_broadcast", "false");
      // No MIME sniffing, decoding or image-content inspection. Original bytes, neutral filename.
      body.set("document", new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }), "receipt.bin");
      return await send("sendDocument", body, true, signal);
    },
  });
}
