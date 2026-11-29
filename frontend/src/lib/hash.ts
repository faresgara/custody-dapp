import { createSHA256 } from "hash-wasm";

/** Files up to this size are hashed in one piece with the Web Crypto API. */
const WEB_CRYPTO_LIMIT = 256 * 1024 * 1024; // 256 MB
const CHUNK = 8 * 1024 * 1024; // 8 MB

const toHex = (bytes: Uint8Array) => "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Computes the SHA-256 of a file entirely in the browser: the file never leaves the computer.
 * Small files use the Web Crypto API; large disk images are streamed in chunks with hash-wasm,
 * so they never have to fit in memory at once.
 * @returns the hash as a 0x-prefixed bytes32 hex string, ready for the contract.
 */
export async function sha256File(file: File, onProgress?: (fraction: number) => void): Promise<string> {
  if (file.size <= WEB_CRYPTO_LIMIT) {
    onProgress?.(0);
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    onProgress?.(1);
    return toHex(new Uint8Array(digest));
  }

  const hasher = await createSHA256();
  hasher.init();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    const chunk = await file.slice(offset, offset + CHUNK).arrayBuffer();
    hasher.update(new Uint8Array(chunk));
    onProgress?.(Math.min(1, (offset + CHUNK) / file.size));
  }
  return "0x" + hasher.digest("hex");
}
