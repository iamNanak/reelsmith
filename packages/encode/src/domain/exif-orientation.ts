/**
 * The EXIF Orientation tag (0x0112) of a picture, read from the head of its file. A phone stores
 * a photo as the sensor saw it and records the turn needed to show it upright; 5–8 turn it a
 * quarter, so the upright picture swaps width and height.
 */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const ORIENTATION_TAG = 0x0112;

/** The upright picture is the stored one turned a quarter: width and height swap. */
export const swapsSides = (orientation: Orientation): boolean => orientation >= 5;

function reader(bytes: Uint8Array, little: boolean) {
  const u16 = (at: number) =>
    little
      ? (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8)
      : ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
  const u32 = (at: number) =>
    little ? u16(at) + u16(at + 2) * 0x10000 : u16(at) * 0x10000 + u16(at + 2);
  return { u16, u32 };
}

const asOrientation = (value: number): Orientation | undefined =>
  value >= 1 && value <= 8 ? (value as Orientation) : undefined;

/** Orientation from a TIFF block (Exif payload): IFD0's Orientation entry, if any. */
export function tiffOrientation(tiff: Uint8Array): Orientation | undefined {
  const order = String.fromCharCode(tiff[0] ?? 0, tiff[1] ?? 0);
  if (order !== 'II' && order !== 'MM') return undefined;
  const { u16, u32 } = reader(tiff, order === 'II');
  if (u16(2) !== 42) return undefined;
  const ifd = u32(4);
  const entries = Math.min(u16(ifd), Math.floor((tiff.length - ifd - 2) / 12));
  for (let i = 0; i < entries; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === ORIENTATION_TAG) return asOrientation(u16(entry + 8));
  }
  return undefined;
}

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0, 0]; // "Exif\0\0"

const startsWith = (bytes: Uint8Array, at: number, prefix: readonly number[]) =>
  prefix.every((byte, i) => bytes[at + i] === byte);

/** Orientation of a JPEG from its APP1 Exif segment; undefined when it has none in `head`. */
export function jpegOrientation(head: Uint8Array): Orientation | undefined {
  if (head[0] !== 0xff || head[1] !== 0xd8) return undefined;
  const { u16 } = reader(head, false);
  // Markers up to the first scan; the Exif segment sits among the first ones.
  for (let at = 2; at + 4 <= head.length && head[at] === 0xff; at += 2 + u16(at + 2)) {
    const marker = head[at + 1];
    if (marker === 0xda || marker === 0xd9) return undefined;
    if (marker === 0xe1 && startsWith(head, at + 4, EXIF_HEADER)) {
      return tiffOrientation(head.subarray(at + 10, at + 2 + u16(at + 2)));
    }
  }
  return undefined;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const EXIF_CHUNK = [0x65, 0x58, 0x49, 0x66]; // "eXIf"
const IDAT_CHUNK = [0x49, 0x44, 0x41, 0x54];

/** Orientation of a PNG from its eXIf chunk (before the first IDAT); undefined when none. */
export function pngOrientation(head: Uint8Array): Orientation | undefined {
  if (!startsWith(head, 0, PNG_SIGNATURE)) return undefined;
  const { u32 } = reader(head, false);
  let at = 8;
  while (at + 8 <= head.length) {
    const length = u32(at);
    if (startsWith(head, at + 4, IDAT_CHUNK)) return undefined;
    if (startsWith(head, at + 4, EXIF_CHUNK)) {
      return tiffOrientation(head.subarray(at + 8, at + 8 + length));
    }
    at += 12 + length;
  }
  return undefined;
}
