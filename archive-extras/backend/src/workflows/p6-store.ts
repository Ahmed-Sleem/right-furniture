import type { P6ProofMediaType } from "./p6-image.js";

/**
 * Private object access has no list, public URL, pre-signing, credential, or
 * provider concept. A future runtime must inject a reviewed private adapter.
 */
export interface P6PrivateObjectStore {
  put(input: { readonly objectKey: string; readonly bytes: Uint8Array; readonly mediaType: P6ProofMediaType }): Promise<void>;
  get(objectKey: string): Promise<{ readonly bytes: Uint8Array; readonly mediaType: P6ProofMediaType } | undefined>;
  delete(objectKey: string): Promise<void>;
}
