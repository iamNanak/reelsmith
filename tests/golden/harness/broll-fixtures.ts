// B-roll golden pictures (decision 0014, Part A), generated on every run so no binary picture is
// committed and no licence applies. Pure argument builders plus one splice; generateBrollFixtures
// is the only part that runs ffmpeg (through the no-shell runTool).
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { err, ok, type Result } from '@reelsmith/schema';
import { runTool } from './run-tool.js';

export const BROLL_FIXTURE_IDS = [
  'landscape-exif.jpg',
  'alpha.png',
  'portrait.png',
  'tiny.png',
] as const;

type BrollFixtureId = (typeof BROLL_FIXTURE_IDS)[number];

export interface BrollFixture {
  readonly id: BrollFixtureId;
  /** ffmpeg arguments; the output path is the last argument, on its own. */
  readonly args: (outDir: string) => string[];
}

type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const STILL = ['-frames:v', '1'];

function still(id: BrollFixtureId, graph: string, extra: readonly string[] = []) {
  return (outDir: string): string[] => [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    graph,
    ...STILL,
    ...extra,
    join(outDir, id),
  ];
}

/** Centre 800x800 picture whose ring (radius 250 to 330) is fully transparent. */
const RING =
  "color=c=black:s=800x800,format=rgba,geq=r=220:g=120:b=40:a='if(between(hypot(X-400,Y-400),250,330),0,255)'";
const GRADIENT = "nullsrc=s=1080x1440,format=rgb24,geq=r='255*Y/H':g='128+100*X/W':b='255-255*Y/H'";

export const BROLL_FIXTURES: readonly BrollFixture[] = [
  {
    id: 'landscape-exif.jpg',
    args: still('landscape-exif.jpg', 'testsrc2=s=1600x900', [
      '-c:v',
      'mjpeg',
      '-pix_fmt',
      'yuvj420p',
      '-q:v',
      '2',
    ]),
  },
  { id: 'alpha.png', args: still('alpha.png', RING, ['-pix_fmt', 'rgba']) },
  { id: 'portrait.png', args: still('portrait.png', GRADIENT) },
  { id: 'tiny.png', args: still('tiny.png', 'testsrc2=s=320x240') },
];

const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];

/** Big-endian TIFF with one IFD0 entry: Orientation (0x0112), SHORT, count 1. */
function exifSegment(orientation: Orientation): number[] {
  const tiff = [
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0,
    0,
    0,
    8, // "MM", 42, IFD0 at offset 8
    0,
    1, // one entry
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0, // Orientation
    0,
    0,
    0,
    0, // no next IFD
  ];
  const payload = [...Buffer.from('Exif\0\0', 'latin1'), ...tiff];
  return [0xff, 0xe1, ...u16(payload.length + 2), ...payload];
}

/** After SOI, and after a leading JFIF APP0 when there is one. */
function insertAt(jpeg: Uint8Array): number {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('not a JPEG');
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) return 4 + ((jpeg[4] ?? 0) << 8) + (jpeg[5] ?? 0);
  return 2;
}

/** The same JPEG with an Exif APP1 segment that holds only the Orientation tag. */
export function withExifOrientation(jpeg: Uint8Array, orientation: Orientation): Uint8Array {
  const at = insertAt(jpeg);
  return Uint8Array.from([...jpeg.slice(0, at), ...exifSegment(orientation), ...jpeg.slice(at)]);
}

/** Makes every fixture in `outDir` (which must exist). */
export async function generateBrollFixtures(outDir: string): Promise<Result<void, string>> {
  for (const fixture of BROLL_FIXTURES) {
    const run = await runTool({ bin: 'ffmpeg', args: fixture.args(outDir) });
    if (!run.ok) return err(run.error);
  }
  const jpeg = join(outDir, 'landscape-exif.jpg');
  await writeFile(jpeg, withExifOrientation(await readFile(jpeg), 6));
  return ok(undefined);
}
