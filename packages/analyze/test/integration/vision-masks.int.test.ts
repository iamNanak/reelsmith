// The real Apple Vision helper on golden clips: frame counts, mask size, a non-empty mask,
// abort, and the time for 30 s of 1080x1920 video. Skips without the helper or ffmpeg.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeProcessRunner, createNodeWorkFs } from '@reelsmith/platform';
import type { Analysis } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppleVisionMasker } from '../../src/adapters/apple-vision-masker.adapter.js';
import { createFfprobeMediaProbe } from '../../src/adapters/ffmpeg.adapter.js';
import { buildMediaInfo } from '../../src/domain/media-info.js';
import { expectedMaskFrames, maskGeometry } from '../../src/domain/mask-geometry.js';
import { bin, clip, visionHelper } from './env.js';

const runner = createNodeProcessRunner();
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';
const ffprobe = bin.ffprobe ?? 'ffprobe';
const masker = createAppleVisionMasker({
  runner,
  ffmpeg,
  ffprobe,
  helper: visionHelper ?? 'reelsmith-vision',
  fs: createNodeWorkFs(),
});
const clips = [
  { id: 'talking-head-01', path: clip('talking-head-01', 'webm') },
  { id: 'podcast-two-speakers-01', path: clip('podcast-two-speakers-01', 'webm') },
];
/** 1080x1920 at 30 fps; trimmed to 30 s for the timing run. */
const thirtySecondSource = clip('noisy-room-01', 'webm');
const ready =
  visionHelper !== undefined &&
  bin.ffmpeg !== undefined &&
  bin.ffprobe !== undefined &&
  clips.every((entry) => entry.path !== undefined);
let dir = '';

async function probeMedia(path: string): Promise<Analysis['media']> {
  const facts = await createFfprobeMediaProbe({ runner, ffprobe }).probe({ path });
  if (!facts.ok) throw new Error(facts.error.message);
  const info = buildMediaInfo({ path, facts: facts.value, file: { sizeBytes: 1, sha256: 'a' } });
  if (!info.ok) throw new Error(info.error.message);
  return info.value;
}

function maskFacts(path: string): { width: number; height: number; frames: number } {
  const out = execFileSync(ffprobe, [
    ...['-v', 'error', '-count_frames', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=width,height,nb_read_frames', '-of', 'csv=p=0', path],
  ]);
  const [width = 0, height = 0, frames = 0] = out.toString().trim().split(',').map(Number);
  return { width, height, frames };
}

/** Share of pixels at or above 128, over one frame per second. */
function personShare(path: string): number {
  const gray = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', path, '-vf', 'fps=1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
    { maxBuffer: 1024 * 1024 * 1024 },
  );
  let person = 0;
  for (const value of gray) if (value >= 128) person += 1;
  return person / gray.length;
}

async function timedMask(input: string, name: string) {
  const media = await probeMedia(input);
  const outDir = join(dir, name);
  const started = Date.now();
  const result = await masker.mask({ input, outDir, media });
  const seconds = (Date.now() - started) / 1000;
  return { result, media, seconds, path: join(outDir, 'person-mask.mkv') };
}

function log(line: string): void {
  process.stdout.write(`${line}\n`);
}

describe.skipIf(!ready)('AppleVisionMasker with the real helper', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'rs-vision-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each(clips)(
    '$id: one mask frame per grid frame, planned size, a person in it',
    async (entry) => {
      const { result, media, seconds, path } = await timedMask(entry.path ?? '', entry.id);
      expect(result).toEqual({ ok: true, value: 'ready' });
      const facts = maskFacts(path);
      const size = maskGeometry(media);
      expect([facts.width, facts.height]).toEqual([size.width, size.height]);
      const frameRate = media.frameRate ?? { num: 0, den: 1 };
      const expected = expectedMaskFrames({ durationMs: media.durationMs, frameRate });
      expect(Math.abs(facts.frames - expected)).toBeLessThanOrEqual(1);
      const share = personShare(path);
      expect(share).toBeGreaterThan(0.02);
      const source = `${String(media.width)}x${String(media.height)}`;
      const mask = `${String(facts.width)}x${String(facts.height)}`;
      log(
        `${entry.id}: ${String(media.durationMs / 1000)} s ${source} -> mask ${mask}, ` +
          `${String(facts.frames)}/${String(expected)} frames, ${seconds.toFixed(1)} s, ` +
          `person ${(share * 100).toFixed(1)}%`,
      );
    },
    300_000,
  );

  it.skipIf(thirtySecondSource === undefined)(
    'times 30 s of 1080x1920 video',
    async () => {
      const trimmed = join(dir, 'thirty.webm');
      const trim = ['-i', thirtySecondSource ?? '', '-t', '30', '-c', 'copy', trimmed];
      execFileSync(ffmpeg, ['-v', 'error', '-y', ...trim]);
      const { result, media, seconds } = await timedMask(trimmed, 'thirty');
      expect(result).toEqual({ ok: true, value: 'ready' });
      const clipSeconds = media.durationMs / 1000;
      log(
        `30 s mask timing: ${String(clipSeconds)} s of ${String(media.width)}x` +
          `${String(media.height)} in ${seconds.toFixed(1)} s ` +
          `(${(clipSeconds / seconds).toFixed(2)}x real time)`,
      );
    },
    300_000,
  );

  it('aborting mid-mask stops everything and leaves no file', async () => {
    const input = clips[0]?.path ?? '';
    const media = await probeMedia(input);
    const outDir = join(dir, 'abort');
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, 1500);
    const result = await masker.mask({ input, outDir, media, signal: controller.signal });
    expect(!result.ok && result.error.code).toBe('ABORTED');
    expect(existsSync(join(outDir, 'person-mask.mkv'))).toBe(false);
  });
});
