import { join } from 'node:path';
import type { Analysis } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  openSourceFrames,
  type RgbaFrame,
  type SourceFramesRequest,
} from '../../src/application/open-source-frames.js';
import type { SourceWarning } from '../../src/domain/source-warnings.js';
import { ffmpegPresent, ffmpegSync, makeTempDir } from './ffmpeg-env.js';
import { alphaAt, analysisFor, deps, expectAligned, squareClip, timeline } from './square-clips.js';

/** Runs openSourceFrames to the end; returns the warnings and a check result per frame. */
async function run<T>(
  req: Omit<SourceFramesRequest, 'timeline' | 'onWarning'>,
  check: (frame: RgbaFrame, index: number) => T,
): Promise<{ warnings: SourceWarning[]; checks: T[] }> {
  const warnings: SourceWarning[] = [];
  const source = openSourceFrames(deps(), {
    ...req,
    timeline,
    onWarning: (w) => warnings.push(w),
  });
  if (!source.ok) throw new Error(source.error.message);
  const checks: T[] = [];
  for await (const frame of source.value.frames()) checks.push(check(frame, checks.length));
  return { warnings, checks };
}

/** True when every sampled pixel is fully opaque (no person cut-out at all). */
function allOpaque(frame: RgbaFrame): boolean {
  for (let y = 0; y < frame.height; y += 37) {
    for (let x = 0; x < frame.width; x += 37) if (alphaAt(frame, x, y) !== 255) return false;
  }
  return true;
}

const codes = (warnings: readonly SourceWarning[]): string[] => warnings.map((w) => w.code);

describe.skipIf(!ffmpegPresent)('openSourceFrames warnings and mask edge cases', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;
  let analysis: Analysis;
  const maskWith = (frames: number): string => {
    const path = join(temp.dir, `mask-${String(frames)}.mkv`);
    const source = squareClip('480x270', 'gray');
    ffmpegSync(['-f', 'lavfi', '-i', source, '-frames:v', String(frames), '-c:v', 'ffv1', path]);
    return path;
  };

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'clip.mkv');
    ffmpegSync(['-f', 'lavfi', '-i', squareClip('640x360', 'yuv420p'), '-c:v', 'ffv1', clip]);
    analysis = analysisFor(clip);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('repeats the last mask frame, silently, when the mask is 1 frame short', async () => {
    const result = await run({ analysis, maskPath: maskWith(59) }, (frame) => allOpaque(frame));
    expect(result.warnings).toEqual([]);
    expect(result.checks).toHaveLength(45);
    expect(result.checks.every((opaque) => !opaque)).toBe(true);
  });

  it('uses alpha 255 after the mask ends and warns MASK_SHORT when it is far short', async () => {
    // 30 mask frames = source 0–29 = output 0–14; output 15+ is source 30+ (no mask).
    const result = await run({ analysis, maskPath: maskWith(30) }, (frame, index) => {
      if (index === 0) expectAligned(frame);
      return allOpaque(frame);
    });
    expect(codes(result.warnings)).toEqual(['MASK_SHORT']);
    expect(result.checks).toHaveLength(45);
    expect(result.checks.slice(0, 15).every((opaque) => !opaque)).toBe(true);
    expect(result.checks.slice(15).every((opaque) => opaque)).toBe(true);
  });

  it('renders without a mask and warns MASK_NOT_FOUND when the file is missing', async () => {
    const maskPath = join(temp.dir, 'no-such-mask.mkv');
    const result = await run({ analysis, maskPath }, (frame) => allOpaque(frame));
    expect(codes(result.warnings)).toEqual(['MASK_NOT_FOUND']);
    expect(result.checks).toEqual(new Array(45).fill(true));
  });

  it('ignores a mask when the analysis says masks are not ready', async () => {
    const unready: Analysis = { ...analysis, masks: { person: 'unavailable' } };
    const maskPath = maskWith(60);
    const result = await run({ analysis: unready, maskPath }, (frame) => allOpaque(frame));
    expect(result.warnings).toEqual([]);
    expect(result.checks.every((opaque) => opaque)).toBe(true);
  });

  it('warns HDR_APPROXIMATE for an HLG clip and still streams every frame', async () => {
    const hdr = join(temp.dir, 'hlg.mkv');
    const hlg = squareClip('640x360', 'yuv420p', [
      'setparams=color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc',
      'format=yuv420p10le',
    ]);
    ffmpegSync(['-f', 'lavfi', '-i', hlg, '-c:v', 'ffv1', hdr]);
    const result = await run({ analysis: analysisFor(hdr) }, () => true);
    expect(codes(result.warnings)).toEqual(['HDR_APPROXIMATE']);
    expect(result.checks).toHaveLength(45);
  });
});
