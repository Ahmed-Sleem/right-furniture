/** Shared build preflight. Also run on the final staged Worker assets when that package exists. */
import { lstat, readdir } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";

export const WORKER_STATIC_ASSET_LIMITS = Object.freeze({ files: 20_000, fileBytes: 25 * 1024 * 1024 });
export async function inspectWorkerAssets(root: string, limits: { readonly files: number; readonly fileBytes: number } = WORKER_STATIC_ASSET_LIMITS) {
  if (!Number.isSafeInteger(limits.files) || limits.files < 1 || !Number.isSafeInteger(limits.fileBytes) || limits.fileBytes < 1) throw new Error("Invalid Worker asset budgets.");
  let files = 0; let bytes = 0; let largestFileBytes = 0;
  const paths = new Set<string>();
  async function visit(path: string): Promise<void> {
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) throw new Error("Worker assets must not contain symbolic links.");
    const key = relative(root, path).normalize("NFC").toLowerCase();
    if (paths.has(key)) throw new Error("Worker asset paths must not collide.");
    paths.add(key);
    if (stat.isDirectory()) {
      for (const name of (await readdir(path)).sort()) await visit(resolve(path, name));
    } else if (stat.isFile()) {
      files++; bytes += stat.size; largestFileBytes = Math.max(largestFileBytes, stat.size);
      if (files > limits.files || stat.size > limits.fileBytes) throw new Error("Worker assets exceed the reviewed static asset budgets.");
    } else throw new Error("Worker assets must be regular files or directories.");
  }
  if (!(await lstat(root)).isDirectory()) throw new Error("Worker assets require a directory.");
  await visit(root);
  return { files, bytes, largestFileBytes };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const metrics = await inspectWorkerAssets(resolve(import.meta.dirname, "../../../runtime"));
  console.log("Worker runtime-asset preflight (not a staged deployment package):", JSON.stringify(metrics));
}
