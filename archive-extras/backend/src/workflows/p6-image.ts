/** Shared detected-image authority for uploads, private storage and bounded staff viewing. */
export const P6_PROOF_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type P6ProofMediaType = typeof P6_PROOF_MEDIA_TYPES[number];
export function isP6ProofMediaType(value: unknown): value is P6ProofMediaType {
  return P6_PROOF_MEDIA_TYPES.some((type) => type === value);
}

export interface P6ProofMetadata {
  readonly mediaType: P6ProofMediaType;
  readonly byteSize: number;
  readonly width: number;
  readonly height: number;
  readonly checksumSha256: string;
}

export interface P6ValidatedProofImage extends P6ProofMetadata {
  readonly bytes: Uint8Array;
}

export class P6ProofValidationError extends Error {
  public constructor() {
    super("P6 proof image is not an accepted bounded image.");
    this.name = "P6ProofValidationError";
  }
}

export const P6_MAX_PROOF_BYTES = 2 * 1024 * 1024;
const MAX_DIMENSION = 4096;
const MAX_PIXELS = 12_000_000;

function readU16BE(bytes: Uint8Array, offset: number): number | undefined {
  if (offset < 0 || offset + 2 > bytes.byteLength) return undefined;
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readU16LE(bytes: Uint8Array, offset: number): number | undefined {
  if (offset < 0 || offset + 2 > bytes.byteLength) return undefined;
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readU24LE(bytes: Uint8Array, offset: number): number | undefined {
  if (offset < 0 || offset + 3 > bytes.byteLength) return undefined;
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
}

function readU32BE(bytes: Uint8Array, offset: number): number | undefined {
  if (offset < 0 || offset + 4 > bytes.byteLength) return undefined;
  return ((bytes[offset]! * 0x1000000) + (bytes[offset + 1]! << 16) + (bytes[offset + 2]! << 8) + bytes[offset + 3]!) >>> 0;
}

function readU32LE(bytes: Uint8Array, offset: number): number | undefined {
  if (offset < 0 || offset + 4 > bytes.byteLength) return undefined;
  return (bytes[offset]! + (bytes[offset + 1]! << 8) + (bytes[offset + 2]! << 16) + (bytes[offset + 3]! * 0x1000000)) >>> 0;
}

function has(bytes: Uint8Array, offset: number, values: readonly number[]): boolean {
  return values.every((value, index) => bytes[offset + index] === value);
}

function jpegDimensions(bytes: Uint8Array): { readonly width: number; readonly height: number } | undefined {
  if (!has(bytes, 0, [0xff, 0xd8]) || !has(bytes, bytes.byteLength - 2, [0xff, 0xd9])) return undefined;
  let offset = 2;
  while (offset + 4 <= bytes.byteLength) {
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    if (marker === undefined || marker === 0xd9 || marker === 0xda) return undefined;
    offset += 1;
    const length = readU16BE(bytes, offset);
    if (length === undefined || length < 2 || offset + length > bytes.byteLength) return undefined;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 8) return undefined;
      const height = readU16BE(bytes, offset + 3);
      const width = readU16BE(bytes, offset + 5);
      return width === undefined || height === undefined ? undefined : { width, height };
    }
    offset += length;
  }
  return undefined;
}

function pngDimensions(bytes: Uint8Array): { readonly width: number; readonly height: number } | undefined {
  if (!has(bytes, 0, [137, 80, 78, 71, 13, 10, 26, 10]) || readU32BE(bytes, 8) !== 13 || !has(bytes, 12, [73, 72, 68, 82])) return undefined;
  const width = readU32BE(bytes, 16);
  const height = readU32BE(bytes, 20);
  if (width === undefined || height === undefined) return undefined;

  // Require a complete bounded chunk sequence rather than trusting an IHDR
  // prefix alone. Full decoding/re-encoding and malware scanning remain a P0b
  // storage pipeline concern; this parser only establishes structural evidence.
  let offset = 8;
  let sawImageData = false;
  while (offset + 12 <= bytes.byteLength) {
    const length = readU32BE(bytes, offset);
    if (length === undefined || offset + 12 + length > bytes.byteLength) return undefined;
    const nextOffset = offset + 12 + length;
    if (offset === 8 && (!has(bytes, offset + 4, [73, 72, 68, 82]) || length !== 13)) return undefined;
    if (has(bytes, offset + 4, [73, 68, 65, 84])) {
      if (length < 1) return undefined;
      sawImageData = true;
    }
    if (has(bytes, offset + 4, [73, 69, 78, 68])) {
      return sawImageData && length === 0 && nextOffset === bytes.byteLength ? { width, height } : undefined;
    }
    offset = nextOffset;
  }
  return undefined;
}

function webpDimensions(bytes: Uint8Array): { readonly width: number; readonly height: number } | undefined {
  if (!has(bytes, 0, [82, 73, 70, 70]) || !has(bytes, 8, [87, 69, 66, 80])) return undefined;
  const riffLength = readU32LE(bytes, 4);
  if (riffLength === undefined || riffLength + 8 !== bytes.byteLength) return undefined;
  let offset = 12;
  let detected: { readonly width: number; readonly height: number } | undefined;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) return undefined;
    const length = readU32LE(bytes, offset + 4);
    if (length === undefined) return undefined;
    const nextOffset = offset + 8 + length + (length % 2);
    if (nextOffset > bytes.byteLength) return undefined;
    if (detected === undefined && has(bytes, offset, [86, 80, 56, 88]) && length >= 10) {
      const width = readU24LE(bytes, offset + 12);
      const height = readU24LE(bytes, offset + 15);
      if (width === undefined || height === undefined) return undefined;
      detected = { width: width + 1, height: height + 1 };
    }
    if (detected === undefined && has(bytes, offset, [86, 80, 56, 32]) && length >= 10 && has(bytes, offset + 8 + 3, [0x9d, 0x01, 0x2a])) {
      const width = readU16LE(bytes, offset + 8 + 6);
      const height = readU16LE(bytes, offset + 8 + 8);
      if (width === undefined || height === undefined) return undefined;
      detected = { width: width & 0x3fff, height: height & 0x3fff };
    }
    if (detected === undefined && has(bytes, offset, [86, 80, 56, 76]) && length >= 5 && bytes[offset + 8] === 0x2f) {
      const packed = readU32LE(bytes, offset + 9);
      if (packed === undefined) return undefined;
      detected = { width: (packed & 0x3fff) + 1, height: ((packed >> 14) & 0x3fff) + 1 };
    }
    offset = nextOffset;
  }
  return detected;
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", asArrayBuffer(bytes)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Detects dimensions from binary bytes; no declared MIME type or filename is trusted. */
export async function validateSingleP6ProofImage(inputs: readonly Uint8Array[]): Promise<P6ValidatedProofImage> {
  if (inputs.length !== 1) throw new P6ProofValidationError();
  const bytes = inputs[0];
  if (bytes === undefined || bytes.byteLength < 12 || bytes.byteLength > P6_MAX_PROOF_BYTES) throw new P6ProofValidationError();
  const jpeg = jpegDimensions(bytes);
  const png = jpeg === undefined ? pngDimensions(bytes) : undefined;
  const webp = jpeg === undefined && png === undefined ? webpDimensions(bytes) : undefined;
  const detected = jpeg === undefined ? (png === undefined ? webp : png) : jpeg;
  const mediaType: P6ProofMediaType | undefined = jpeg === undefined ? (png === undefined ? (webp === undefined ? undefined : "image/webp") : "image/png") : "image/jpeg";
  if (detected === undefined || mediaType === undefined || detected.width < 1 || detected.height < 1 || detected.width > MAX_DIMENSION || detected.height > MAX_DIMENSION || detected.width * detected.height > MAX_PIXELS) {
    throw new P6ProofValidationError();
  }
  return { bytes: new Uint8Array(bytes), mediaType, byteSize: bytes.byteLength, width: detected.width, height: detected.height, checksumSha256: await sha256(bytes) };
}
