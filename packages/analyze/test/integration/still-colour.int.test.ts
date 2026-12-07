import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeProcessRunner } from '@reelsmith/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfmpegStillExtractor } from '../../src/adapters/ffmpeg.adapter.js';
import { bin } from './env.js';

// Same vectors as encode's still-colour.int.test.ts: a flat #C87838 must come back ±3.
const RGB = [200, 120, 56];
const TOLERANCE = 3;
const EXACT = 'accurate_rnd+full_chroma_int';
const UNTAGGED =
  ',setparams=colorspace=unknown:range=unknown:color_primaries=unknown:color_trc=unknown';
const HDR_LOOK =
  'format=yuv420p10le,colorspace=all=bt709:iall=bt2020:format=yuv420p:dither=fsb,' +
  `scale=1:1:flags=area+${EXACT}:in_color_matrix=bt709:in_range=tv,format=rgb24`;

const ffmpeg = bin.ffmpeg;
const ready = ffmpeg !== undefined && bin.ffprobe !== undefined;

function run(args: readonly string[]): Buffer {
  if (ffmpeg === undefined) throw new Error('ffmpeg missing');
  return execFileSync(ffmpeg, ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args]);
}

interface ClipSpec {
  readonly size: string;
  readonly matrix: string;
  readonly after?: string;
  readonly pixFmt?: string;
  readonly out: readonly string[];
}

/** One second of #C87838, converted from RGB into `matrix`, limited range, exactly. */
function solidClip(path: string, spec: ClipSpec): string {
  const convert = `scale=flags=${EXACT}:out_color_matrix=${spec.matrix}:out_range=tv`;
  run([
    ...['-f', 'lavfi', '-i', `color=c=0xC87838:s=${spec.size}:r=10:d=1,format=rgb24`],
    ...['-vf', `${convert},format=${spec.pixFmt ?? 'yuv420p'}${spec.after ?? ''}`],
    ...spec.out,
    path,
  ]);
  return path;
}

/** Mean colour of a JPEG, read the way JFIF defines it (full-range BT.601). */
function jpegRgb(path: string): number[] {
  const vf = `scale=1:1:flags=area+${EXACT}:in_range=full:in_color_matrix=bt601,format=rgb24`;
  return [...run(['-i', path, '-vf', vf, '-f', 'rawvideo', 'pipe:1'])];
}

function expectNear(rgb: readonly number[], expected: readonly number[]): void {
  const error = Math.max(...rgb.map((v, i) => Math.abs(v - (expected[i] ?? 0))));
  expect(error, `got ${rgb.join(',')}, want ${expected.join(',')}`).toBeLessThanOrEqual(TOLERANCE);
}

describe.skipIf(!ready)('ffmpeg StillExtractor colour (real)', () => {
  let work = '';
  const extractor = () =>
    createFfmpegStillExtractor({
      runner: createNodeProcessRunner(),
      ffmpeg: bin.ffmpeg ?? 'ffmpeg',
      ffprobe: bin.ffprobe ?? 'ffprobe',
    });

  async function stillOf(clip: string, name: string): Promise<number[]> {
    const result = await extractor().extract({
      input: clip,
      atMs: [400],
      outDir: join(work, name),
    });
    if (!result.ok) throw new Error(result.error.message);
    return jpegRgb(result.value[0]?.path ?? '');
  }

  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), 'reelsmith-still-colour-'));
  });
  afterAll(async () => {
    await rm(work, { recursive: true, force: true });
  });

  it('shows a BT.709 limited-range tagged clip (like our reels) in its true colour', async () => {
    const reel = solidClip(join(work, 'reel.mkv'), {
      size: '1080x1920',
      matrix: 'bt709',
      out: ['-c:v', 'ffv1', '-color_range', 'tv', '-colorspace', 'bt709'],
    });
    expectNear(await stillOf(reel, 'reel'), RGB);
  });

  it('shows a tagged BT.601 SD clip in its true colour', async () => {
    const sd = solidClip(join(work, 'sd601.mkv'), {
      size: '640x360',
      matrix: 'bt601',
      out: ['-c:v', 'ffv1', '-color_range', 'tv', '-colorspace', 'smpte170m'],
    });
    expectNear(await stillOf(sd, 'sd601'), RGB);
  });

  it('reads an untagged HD clip as BT.709 and an untagged SD clip as BT.601', async () => {
    const hd = solidClip(join(work, 'hd-untagged.mkv'), {
      size: '1920x1080',
      matrix: 'bt709',
      after: UNTAGGED,
      out: ['-c:v', 'ffv1'],
    });
    const sd = solidClip(join(work, 'sd-untagged.mkv'), {
      size: '640x360',
      matrix: 'bt601',
      after: UNTAGGED,
      out: ['-c:v', 'ffv1'],
    });
    expectNear(await stillOf(hd, 'hd-untagged'), RGB);
    expectNear(await stillOf(sd, 'sd-untagged'), RGB);
  });

  it('shows an HDR (BT.2020) clip as the reel will: through the same approximation', async () => {
    const hdr = solidClip(join(work, 'hdr.mkv'), {
      size: '1280x720',
      matrix: 'bt2020',
      pixFmt: 'yuv420p10le',
      out: ['-c:v', 'ffv1', '-color_range', 'tv', '-colorspace', 'bt2020nc'],
    });
    const reelLook = [
      ...run(['-i', hdr, '-frames:v', '1', '-vf', HDR_LOOK, '-f', 'rawvideo', 'pipe:1']),
    ];
    expectNear(await stillOf(hdr, 'hdr'), reelLook);
  });
});
