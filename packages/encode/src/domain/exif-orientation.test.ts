import { describe, expect, it } from 'vitest';
import {
  jpegOrientation,
  pngOrientation,
  swapsSides,
  tiffOrientation,
} from './exif-orientation.js';

function tiff(orientation: number, little = false): number[] {
  const u16 = (n: number) => (little ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const order = little ? [0x49, 0x49] : [0x4d, 0x4d];
  const ifd = little ? [8, 0, 0, 0] : [0, 0, 0, 8];
  const count = little ? [1, 0, 0, 0] : [0, 0, 0, 1];
  // One unrelated entry (ImageWidth) first, then Orientation.
  const width = [...u16(0x0100), ...u16(3), ...count, ...u16(640), 0, 0];
  const entry = [...u16(0x0112), ...u16(3), ...count, ...u16(orientation), 0, 0];
  return [...order, ...u16(42), ...ifd, ...u16(2), ...width, ...entry, 0, 0, 0, 0];
}

const exif = (orientation: number, little = false) => [
  ...Buffer.from('Exif\0\0', 'latin1'),
  ...tiff(orientation, little),
];

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

const jfif = segment(0xe0, [...Buffer.from('JFIF\0', 'latin1'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const scan = [0xff, 0xda, 0, 2];

function png(chunks: [string, number[]][]): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const body = chunks.flatMap(([type, data]) => [
    ...[24, 16, 8, 0].map((s) => (data.length >> s) & 0xff),
    ...Buffer.from(type, 'latin1'),
    ...data,
    0,
    0,
    0,
    0, // CRC is not checked
  ]);
  return Uint8Array.from([...sig, ...body]);
}

describe('jpegOrientation', () => {
  it('reads big- and little-endian Exif, after a JFIF APP0', () => {
    for (const o of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const head = Uint8Array.from([0xff, 0xd8, ...jfif, ...segment(0xe1, exif(o)), ...scan]);
      expect(jpegOrientation(head)).toBe(o);
    }
    const little = Uint8Array.from([0xff, 0xd8, ...segment(0xe1, exif(6, true))]);
    expect(jpegOrientation(little)).toBe(6);
  });

  it('is undefined with no Exif, a bad value, an XMP APP1, or not a JPEG', () => {
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, ...jfif, ...scan]))).toBeUndefined();
    const bad = Uint8Array.from([0xff, 0xd8, ...segment(0xe1, exif(9))]);
    expect(jpegOrientation(bad)).toBeUndefined();
    const xmp = segment(0xe1, [...Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1')]);
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, ...xmp, ...scan]))).toBeUndefined();
    expect(jpegOrientation(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBeUndefined();
  });

  it('stops safely on a head cut short inside the Exif block', () => {
    const full = [0xff, 0xd8, ...segment(0xe1, exif(6))];
    expect(jpegOrientation(Uint8Array.from(full.slice(0, 24)))).toBeUndefined();
  });
});

describe('pngOrientation', () => {
  it('reads the eXIf chunk before IDAT', () => {
    const head = png([
      ['IHDR', new Array<number>(13).fill(0)],
      ['eXIf', tiff(6)],
      ['IDAT', [1, 2]],
    ]);
    expect(pngOrientation(head)).toBe(6);
  });

  it('ignores eXIf after IDAT, and a PNG without one', () => {
    const after = png([
      ['IHDR', new Array<number>(13).fill(0)],
      ['IDAT', [1]],
      ['eXIf', tiff(6)],
    ]);
    expect(pngOrientation(after)).toBeUndefined();
    expect(pngOrientation(png([['IHDR', new Array<number>(13).fill(0)]]))).toBeUndefined();
  });
});

describe('tiffOrientation / swapsSides', () => {
  it('rejects a bad byte order; 5–8 swap sides', () => {
    expect(tiffOrientation(Uint8Array.from([0x41, 0x41, 0, 42]))).toBeUndefined();
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((o) => swapsSides(o as 1))).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
  });
});
