import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BROLL_FIXTURES, generateBrollFixtures, withExifOrientation } from './broll-fixtures.js';
import { hasTool, runTool } from './run-tool.js';

const SOI_EOI = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
const JFIF = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9,
]);

/** Tag 0x0112 of IFD0 in the TIFF block that starts at `tiff`. */
function ifdOrientation(view: DataView, tiff: number): number | undefined {
  const little = view.getUint16(tiff) === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  const entries = Array.from({ length: view.getUint16(ifd, little) }, (_, i) => ifd + 2 + i * 12);
  const found = entries.find((entry) => view.getUint16(entry, little) === 0x0112);
  return found === undefined ? undefined : view.getUint16(found + 8, little);
}

/** What a JPEG reader does: find the first APP1 Exif segment, read IFD0, return tag 0x0112. */
function readOrientation(jpeg: Uint8Array): number | undefined {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  let at = 2;
  while (at + 4 <= jpeg.length && view.getUint8(at) === 0xff) {
    // marker(2) + length(2) + "Exif\0\0"(6) come before the TIFF block.
    if (view.getUint8(at + 1) === 0xe1) return ifdOrientation(view, at + 10);
    at += 2 + view.getUint16(at + 2);
  }
  return undefined;
}

describe('withExifOrientation', () => {
  it('writes tag 0x0112 = 6 that a JPEG reader finds at the right offset', () => {
    const out = withExifOrientation(SOI_EOI, 6);

    expect(readOrientation(out)).toBe(6);
    expect([...out.slice(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe1]);
    expect([...out.slice(-2)]).toEqual([0xff, 0xd9]);
  });

  it('goes after a leading JFIF segment so the file stays a valid JPEG', () => {
    const out = withExifOrientation(JFIF, 8);

    expect([...out.slice(2, 4)]).toEqual([0xff, 0xe0]);
    expect(readOrientation(out)).toBe(8);
  });

  it('rejects bytes that are not a JPEG', () => {
    expect(() => withExifOrientation(Uint8Array.from([1, 2, 3]), 6)).toThrow('not a JPEG');
  });
});

describe('BROLL_FIXTURES', () => {
  it('pins the JPEG encoder flags so a new ffmpeg default cannot change the picture', () => {
    const jpeg = BROLL_FIXTURES.find((fixture) => fixture.id === 'landscape-exif.jpg');
    const args = jpeg?.args('/out') ?? [];
    expect(args).toEqual(
      expect.arrayContaining(['-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', '2']),
    );
  });

  it('lists the four pictures the golden case needs', () => {
    expect(BROLL_FIXTURES.map((fixture) => fixture.id)).toEqual([
      'landscape-exif.jpg',
      'alpha.png',
      'portrait.png',
      'tiny.png',
    ]);
  });

  it('fixture args keep output paths as separate args', () => {
    const outDir = resolve('/tmp/my run/broll fixtures');
    for (const fixture of BROLL_FIXTURES) {
      const args = fixture.args(outDir);

      expect(args.at(-1)).toBe(join(outDir, fixture.id));
      expect(args.filter((arg) => arg.includes(outDir))).toHaveLength(1);
    }
  });
});

const haveFfmpeg = hasTool('ffmpeg') && hasTool('ffprobe');
const outDir = join(import.meta.dirname, '../output/broll-fixtures-test');

async function size(file: string): Promise<string> {
  const args = ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file];
  const probed = await runTool({ bin: 'ffprobe', args });
  return probed.ok ? probed.value.stdout.trim() : probed.error;
}

describe.skipIf(!haveFfmpeg)('generateBrollFixtures', () => {
  it('writes every picture at its size, with EXIF orientation 6 on the JPEG', async () => {
    mkdirSync(outDir, { recursive: true });

    const made = await generateBrollFixtures(outDir);

    expect(made.ok ? '' : made.error).toBe('');
    expect(await size(join(outDir, 'landscape-exif.jpg'))).toBe('1600,900');
    expect(await size(join(outDir, 'alpha.png'))).toBe('800,800');
    expect(await size(join(outDir, 'portrait.png'))).toBe('1080,1440');
    expect(await size(join(outDir, 'tiny.png'))).toBe('320,240');
    expect(readOrientation(readFileSync(join(outDir, 'landscape-exif.jpg')))).toBe(6);
  });
});
