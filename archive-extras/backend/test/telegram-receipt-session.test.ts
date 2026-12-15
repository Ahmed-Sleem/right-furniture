import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { ReceiptOperationInterruptedError, TELEGRAM_RECEIPT_BUDGET_MS, withinReceiptLifetime, relayTelegramReceipt } from "../src/notifications/telegram-receipt-session.js";
import { TELEGRAM_GROUP_SPACING_MS } from "../src/notifications/telegram-ledger.js";
import type { TelegramReceiptProgress } from "../src/notifications/telegram-receipt.js";
const input = { capability: "synthetic-capability", reference: "RF-ORDER-SYNTHETIC", idempotencyKey: "synthetic-key", bytes: new Uint8Array([9, 0, 255]) };
const pending: TelegramReceiptProgress = { state: "pending", acceptedParts: 1, totalParts: 2 };
const sent: TelegramReceiptProgress = { state: "sent", acceptedParts: 2, totalParts: 2 };

test("receipt lifetime validates policy, bounds the whole callback and retires its signal on completion", async () => {
  assert.equal(TELEGRAM_RECEIPT_BUDGET_MS, 30000); let calls = 0; let held: AbortSignal | undefined;
  for (const budget of [0, -1, 0.5, NaN, Infinity, 30001]) await assert.rejects(() => withinReceiptLifetime(new AbortController().signal, async () => { calls++; }, budget), /Invalid receipt budget/);
  assert.equal(calls, 0);
  assert.equal(await withinReceiptLifetime(new AbortController().signal, async (signal) => { held = signal; assert.equal(signal.aborted, false); return 42; }), 42);
  assert.equal(held!.aborted, true);
});

test("receipt lifetime refuses pre-aborted callers before work and stops active caller cancellation", async () => {
  const parent = new AbortController(); parent.abort(); let calls = 0;
  await assert.rejects(() => withinReceiptLifetime(parent.signal, async () => { calls++; }), ReceiptOperationInterruptedError); assert.equal(calls, 0);
  const active = new AbortController(); let signal: AbortSignal | undefined;
  const operation = withinReceiptLifetime(active.signal, async (value) => { signal = value; return await new Promise(() => {}); });
  await setImmediate(); active.abort(); await assert.rejects(operation, ReceiptOperationInterruptedError); assert.equal(signal!.aborted, true);
});

test("receipt lifetime deadline covers non-cooperative work or cleanup and cannot accept a late result", async () => {
  let release!: (value: number) => void; let signal: AbortSignal | undefined;
  const began = Date.now();
  const operation = withinReceiptLifetime(new AbortController().signal, async (value) => { signal = value; return await new Promise<number>((resolve) => { release = resolve; }); }, 10);
  await assert.rejects(operation, ReceiptOperationInterruptedError); assert.ok(Date.now() - began < 1000); assert.equal(signal!.aborted, true);
  release(42); await setImmediate(); await assert.rejects(operation, ReceiptOperationInterruptedError);
  let cleaned = false;
  await assert.rejects(() => withinReceiptLifetime(new AbortController().signal, async () => {
    try { return sent; } finally { cleaned = true; await new Promise(() => {}); }
  }, 10), ReceiptOperationInterruptedError); assert.equal(cleaned, true);
});

test("receipt relay paces pending parts with shared group interval, preserves scope/bytes and waits for whole acknowledgement", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); let calls = 0; const signal = new AbortController().signal;
  const operation = relayTelegramReceipt({ submit: async (capability, reference, key, bytes, passedSignal) => {
    assert.equal(capability, input.capability); assert.equal(reference, input.reference); assert.equal(key, input.idempotencyKey);
    assert.deepEqual(bytes, input.bytes); assert.equal(passedSignal, signal); return ++calls === 1 ? pending : sent;
  } }, input, signal);
  await setImmediate(); assert.equal(calls, 1);
  t.mock.timers.tick(TELEGRAM_GROUP_SPACING_MS - 1); await setImmediate(); assert.equal(calls, 1);
  t.mock.timers.tick(1); assert.deepEqual(await operation, sent); assert.equal(calls, 2);
});

test("receipt relay never automatically repeats uncertain, rate-limited, failed, in-flight or already sent operations", async () => {
  for (const state of ["sent", "retry", "uncertain", "failed", "sending"] as const) {
    let calls = 0; const progress: TelegramReceiptProgress = { ...pending, state, ...(state === "retry" ? { retryAfterSeconds: 120 } : {}) };
    assert.deepEqual(await relayTelegramReceipt({ submit: async () => { calls++; return progress; } }, input, new AbortController().signal), progress); assert.equal(calls, 1);
  }
});

test("receipt relay cancellation during pacing removes the wait and prevents any later part", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); const controller = new AbortController(); let calls = 0;
  const operation = relayTelegramReceipt({ submit: async () => { calls++; return pending; } }, input, controller.signal);
  await setImmediate(); controller.abort(); await assert.rejects(operation, ReceiptOperationInterruptedError);
  t.mock.timers.tick(1000000); await setImmediate(); assert.equal(calls, 1);
});

test("receipt relay late submit completion after total deadline cannot start another part", async () => {
  let calls = 0; let release!: (value: TelegramReceiptProgress) => void;
  const operation = withinReceiptLifetime(new AbortController().signal, async (signal) => await relayTelegramReceipt({ submit: async () => {
    calls++; return await new Promise<TelegramReceiptProgress>((resolve) => { release = resolve; });
  } }, input, signal), 10);
  await assert.rejects(operation, ReceiptOperationInterruptedError); release(pending); await setImmediate(); assert.equal(calls, 1);
  const controller = new AbortController(); let finish!: (value: TelegramReceiptProgress) => void;
  const direct = relayTelegramReceipt({ submit: async () => await new Promise<TelegramReceiptProgress>((resolve) => { finish = resolve; }) }, input, controller.signal);
  controller.abort(); finish(sent); await assert.rejects(direct);
});

test("receipt relay has an independent finite iteration ceiling even if time never advances", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); let calls = 0;
  const operation = relayTelegramReceipt({ submit: async () => { calls++; return pending; } }, input, new AbortController().signal);
  for (let step = 0; step < 64; step++) { await setImmediate(); t.mock.timers.tick(TELEGRAM_GROUP_SPACING_MS); }
  assert.deepEqual(await operation, pending); assert.equal(calls, 64);
});
