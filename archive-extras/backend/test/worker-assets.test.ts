import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectWorkerAssets, WORKER_STATIC_ASSET_LIMITS } from "../scripts/verify-worker-assets.js";

test("Worker asset preflight measures nested bytes and enforces exact inclusive count/file bounds", async () => {
  const root = await mkdtemp(join(tmpdir(), "rf-assets-"));
  try {
    assert.deepEqual(await inspectWorkerAssets(root), { files: 0, bytes: 0, largestFileBytes: 0 });
    assert.deepEqual(WORKER_STATIC_ASSET_LIMITS, { files: 20_000, fileBytes: 25 * 1024 * 1024 });
    await mkdir(join(root, "nested")); await writeFile(join(root, "a"), "abc"); await writeFile(join(root, "nested/b"), "12345");
    await assert.doesNotReject(async () => { assert.deepEqual(await inspectWorkerAssets(root, { files: 2, fileBytes: 5 }), { files: 2, bytes: 8, largestFileBytes: 5 }); });
    await assert.rejects(inspectWorkerAssets(root, { files: 1, fileBytes: 5 }), /budgets/u);
    await assert.rejects(inspectWorkerAssets(root, { files: 2, fileBytes: 4 }), /budgets/u);
    for (const limits of [{ files: 0, fileBytes: 5 }, { files: 2, fileBytes: NaN }, { files: 1.5, fileBytes: 5 }, { files: 1, fileBytes: 0 }]) await assert.rejects(inspectWorkerAssets(root, limits), /Invalid/u);
    await assert.rejects(inspectWorkerAssets(join(root, "a")), /directory/u);
    await assert.rejects(inspectWorkerAssets(join(root, "missing")), /ENOENT/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Worker asset preflight rejects file/directory case and Unicode collisions and symlinks", async () => {
  for (const [left, right] of [["a", "A"], ["é", "e\u0301"]] as const) {
    const root = await mkdtemp(join(tmpdir(), "rf-assets-"));
    try { await mkdir(join(root, left)); await writeFile(join(root, right), "x"); await assert.rejects(inspectWorkerAssets(root), /collide/u); }
    finally { await rm(root, { recursive: true, force: true }); }
  }
  const root = await mkdtemp(join(tmpdir(), "rf-assets-"));
  const socket = createServer();
  try {
    await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.listen(join(root, "socket"), resolve); });
    await assert.rejects(inspectWorkerAssets(root), /regular files/u);
    await new Promise<void>((resolve, reject) => { socket.close((error) => error === undefined ? resolve() : reject(error)); });
    await writeFile(join(root, "a"), "abc"); await symlink(join(root, "a"), join(root, "link"));
    await assert.rejects(inspectWorkerAssets(root), /symbolic/u);
    await symlink(root, join(root, "root-link")); await assert.rejects(inspectWorkerAssets(join(root, "root-link")), /directory|symbolic/u);
  } finally { if (socket.listening) await new Promise<void>((resolve) => socket.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
});
