import type { P6ProofMediaType } from "./p6-image.js";

/**
 * Private object access has no list, public URL, pre-signing, credential, or
 * provider concept. Runtime injects the reviewed create-once private adapter.
 */
export interface P6PrivateObjectStore {
  /** Atomic create-once: never overwrite a committed image or reconciliation fence. */
  put(input: { readonly objectKey: string; readonly bytes: Uint8Array; readonly mediaType: P6ProofMediaType }): Promise<void>;
  /** True only after a durable same-key fence exists; false means an object won the race. */
  fenceMissing(objectKey: string): Promise<boolean>;
  get(objectKey: string): Promise<{ readonly bytes: Uint8Array; readonly mediaType: P6ProofMediaType } | undefined>;
  /** Not used by submission/repair. Never delete a fence or unresolved-write barrier. */
  delete(objectKey: string): Promise<void>;
}
