/** One content-fingerprint rule for package integrity and immutable public caching. */
export function workerAssetSha256(path: string): string | undefined {
  return /(?:\.|\/app-)([a-f0-9]{64})\.[a-z0-9]+$/u.exec(path)?.[1];
}
