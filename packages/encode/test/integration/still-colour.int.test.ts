import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { grabFrames, type GrabDeps } from '../../src/application/grab-frames.js';
import { colourSteps } from '../../src/domain/colour-steps.js';
import { videoEncoderArgs } from '../../src/domain/encoder-args.js';
import { FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import {
  encoders,
  ffmpegBytes,
  ffmpegPresent,
  ffmpegSync,
  makeTempDir,
  toolDeps,
} from './ffmpeg-env.js';

/** #C87838: a warm orange, far enough from grey that a wrong matrix shows. */
const RGB = [200, 120, 56];
const TOLERANCE = 3;
const EXACT = 'accurate_rnd+full_chroma_int';
const UNTAGGED =
  ',setparams=colorspace=unknown:range=unknown:color_primaries=unknown:color_trc=unknown';

function deps(): GrabDeps {
  const tools = toolDeps();
  return { ...tools, probe: createFfprobeSourceProbe(tools) };
}

interface ClipSpec {
  readonly size: string;
  /** Matrix the pixels are really in (scale filter name). */
  readonly matrix: string;
  /** Extra filters after the conversion, e.g. UNTAGGED. */
  readonly after?: string;
  readonly pixFmt?: string;
  /** Codec and tag arguments. */
  readonly out: readonly string[];
}

/** One second of #C87838, converted from RGB into `matrix`, limited range, exactly. */
function solidClip(path: string, spec: ClipSpec): string {
  const convert = `scale=flags=${EXACT}:out_color_matrix=${spec.matrix}:out_range=tv`;
  ffmpegSync([
    ...['-f', 'lavfi', '-i', `color=c=0xC87838:s=${spec.size}:r=10:d=1,format=rgb24`],
    ...['-vf', `${convert},format=${spec.pixFmt ?? 'yuv420p'}${spec.after ?? ''}`],
    ...spec.out,
    path,
  ]);
  return path;
}

/** Mean colour of a JPEG, read the way JFIF defines it (full-range BT.601). */
async function jpegRgb(dir: string, jpeg: Uint8Array, name: string): Promise<number[]> {
  const path = join(dir, `${name}.jpg`);
  await writeFile(path, jpeg);
  const vf = `scale=1:1:flags=area+${EXACT}:in_range=full:in_color_matrix=bt601,format=rgb24`;
  return [...ffmpegBytes(['-i', path, '-vf', vf, '-f', 'rawvideo', 'pipe:1'])];
}

async function stillRgb(dir: string, clip: string, name: string): Promise<number[][]> {
  // 400 ms is a normal seek; 999 s is past the end (clamped onto the last frame).
  const result = await grabFrames(deps(), { path: clip, atMs: [400, 999_000], maxSize: 64 });
  if (!result.ok) throw new Error(result.error.message);
  return Promise.all(
    result.value.map((still, i) => jpegRgb(dir, still.jpeg, `${name}-${String(i)}`)),
  );
}

function expectNear(seen: readonly number[][], expected: readonly number[]): void {
  for (const rgb of seen) {
    const error = rgb.map((v, i) => Math.abs(v - (expected[i] ?? 0)));
    expect(
      Math.max(...error),
      `got ${rgb.join(',')}, want ${expected.join(',')}`,
    ).toBeLessThanOrEqual(TOLERANCE);
  }
}

describe.skipIf(!ffmpegPresent)('grabFrames colour (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;

  beforeAll(async () => {
    temp = await makeTempDir();
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('shows a reel (our encoder, BT.709 limited-range tags) in its true colour', async () => {
    const reel = solidClip(join(temp.dir, 'reel.mp4'), {
      size: '1080x1920',
      matrix: 'bt709',
      out: videoEncoderArgs(encoders.video, { num: 10, den: 1 }),
    });
    expectNear(await stillRgb(temp.dir, reel, 'reel'), RGB);
  });

  it('shows a tagged BT.601 SD clip in its true colour', async () => {
    const sd = solidClip(join(temp.dir, 'sd601.mkv'), {
      size: '640x360',
      matrix: 'bt601',
      out: ['-c:v', 'ffv1', '-color_range', 'tv', '-colorspace', 'smpte170m'],
    });
    expectNear(await stillRgb(temp.dir, sd, 'sd601'), RGB);
  });

  it('reads an untagged HD clip as BT.709 and an untagged SD clip as BT.601', async () => {
    const hd = solidClip(join(temp.dir, 'hd-untagged.mkv'), {
      size: '1920x1080',
      matrix: 'bt709',
      after: UNTAGGED,
      out: ['-c:v', 'ffv1'],
    });
    const sd = solidClip(join(temp.dir, 'sd-untagged.mkv'), {
      size: '640x360',
      matrix: 'bt601',
      after: UNTAGGED,
      out: ['-c:v', 'ffv1'],
    });
    expectNear(await stillRgb(temp.dir, hd, 'hd-untagged'), RGB);
    expectNear(await stillRgb(temp.dir, sd, 'sd-untagged'), RGB);
  });

  it('shows an HDR (BT.2020) clip as the reel will: through the same approximation', async () => {
    const hdr = solidClip(join(temp.dir, 'hdr.mkv'), {
      size: '1280x720',
      matrix: 'bt2020',
      pixFmt: 'yuv420p10le',
      out: ['-c:v', 'ffv1', '-color_range', 'tv', '-colorspace', 'bt2020nc'],
    });
    const plan = colourSteps({ matrix: 'bt2020nc', transfer: 'hlg', bitDepth: 10, height: 720 });
    const steps = new FilterGraphBuilder().chain({ filters: plan.filters }).build();
    const reelLook = `${steps},scale=1:1:flags=area+${EXACT}:in_color_matrix=bt709:in_range=tv,format=rgb24`;
    const expected = [
      ...ffmpegBytes(['-i', hdr, '-frames:v', '1', '-vf', reelLook, '-f', 'rawvideo', 'pipe:1']),
    ];
    expectNear(await stillRgb(temp.dir, hdr, 'hdr'), expected);
  });
});
