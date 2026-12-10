import { describe, expect, it } from 'vitest';
import { heicCacheName, isHeif } from './heif-sniff.js';

function head(brand: string, atOffset = 4): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set(new TextEncoder().encode('ftyp' + brand), atOffset);
  return bytes;
}

describe('isHeif', () => {
  it.each(['heic', 'heix', 'hevc', 'mif1', 'msf1', 'heif'])('is true for brand %s', (brand) => {
    expect(isHeif(head(brand))).toBe(true);
  });

  it('is false for a JPEG head, an mp4 brand and a short head', () => {
    const jpeg = new Uint8Array(32);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    expect(isHeif(jpeg)).toBe(false);
    expect(isHeif(head('isom'))).toBe(false);
    expect(isHeif(new Uint8Array(6))).toBe(false);
  });

  it('is false when ftyp is not at offset 4', () => {
    expect(isHeif(head('heic', 8))).toBe(false);
  });
});

describe('heicCacheName', () => {
  it('is stable, 16 hex digits plus .png', () => {
    const name = heicCacheName('/a/b.heic', 10, 20);
    expect(name).toBe(heicCacheName('/a/b.heic', 10, 20));
    expect(name).toMatch(/^[0-9a-f]{16}\.png$/);
  });

  it('changes with path, size or mtime', () => {
    const base = heicCacheName('/a/b.heic', 10, 20);
    expect(heicCacheName('/a/c.heic', 10, 20)).not.toBe(base);
    expect(heicCacheName('/a/b.heic', 11, 20)).not.toBe(base);
    expect(heicCacheName('/a/b.heic', 10, 21)).not.toBe(base);
  });
});
