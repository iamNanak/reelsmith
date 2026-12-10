const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'mif1', 'msf1', 'heif']);

/** HEIF/HEIC by its `ftyp` brand (bytes 4–11 of the head); the extension is never trusted. */
export function isHeif(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  const text = new TextDecoder('latin1').decode(head.subarray(4, 12));
  return text.startsWith('ftyp') && HEIF_BRANDS.has(text.slice(4));
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

/** Stable cache file name: FNV-1a 64-bit of path, size and mtime, as hex, plus `.png`. */
export function heicCacheName(realPath: string, sizeBytes: number, mtimeMs: number): string {
  // v2: the cached PNG is turned upright; a name from before that would reuse a sideways PNG.
  const key = `v2\0${realPath}\0${String(sizeBytes)}\0${String(mtimeMs)}`;
  const bytes = new TextEncoder().encode(key);
  let hash = FNV_OFFSET;
  for (const byte of bytes) hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & MASK_64;
  return `${hash.toString(16).padStart(16, '0')}.png`;
}
