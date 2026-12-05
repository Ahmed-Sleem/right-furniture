/** Synthetic encrypted PGlite backup proof for P2; production backup remains a P0b procedure. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { PGlite } from "@electric-sql/pglite";

export interface EncryptedSyntheticBackup {
  readonly ciphertext: Buffer;
  readonly iv: Buffer;
  readonly authTag: Buffer;
  readonly plaintextChecksum: string;
}

function checksum(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Encrypts an isolated PGlite data dump with a supplied 32-byte test key. */
export async function createEncryptedSyntheticBackup(
  database: PGlite,
  key: Buffer,
): Promise<EncryptedSyntheticBackup> {
  if (key.length !== 32) {
    throw new Error("Synthetic backup key must be exactly 32 bytes.");
  }

  const dump = await database.dumpDataDir();
  const plaintext = Buffer.from(await dump.arrayBuffer());
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

  return {
    ciphertext,
    iv,
    authTag: cipher.getAuthTag(),
    plaintextChecksum: checksum(plaintext),
  };
}

/** Decrypts a backup, verifies its checksum, and opens an isolated restored PGlite instance. */
export async function restoreEncryptedSyntheticBackup(
  backup: EncryptedSyntheticBackup,
  key: Buffer,
): Promise<PGlite> {
  const decipher = createDecipheriv("aes-256-gcm", key, backup.iv);
  decipher.setAuthTag(backup.authTag);
  const plaintext = Buffer.concat([decipher.update(backup.ciphertext), decipher.final()]);

  if (checksum(plaintext) !== backup.plaintextChecksum) {
    throw new Error("Synthetic backup checksum mismatch.");
  }

  return new PGlite({ loadDataDir: new Blob([plaintext]) });
}
