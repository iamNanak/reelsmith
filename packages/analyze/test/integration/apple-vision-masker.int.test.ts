// AppleVisionMasker with real ffmpeg on both sides and fake helpers in the middle, one per exit
// code. platform is forced to 'darwin' so the pipeline logic is tested on any OS with ffmpeg.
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
import { bin } from './env.js';
import { makeClip, writeFakeHelper, type FakeHelper } from './fake-helpers.js';

const runner = createNodeProcessRunner();
// The fake helpers are `#!` scripts, which Windows cannot start; the Apple Vision helper they
// stand in for only exists on macOS anyway. Tests that need no helper still run on Windows.
const NO_SCRIPT_HELPERS = process.platform === 'win32';
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';
const ffprobe = bin.ffprobe ?? 'ffprobe';
let dir = '';
let clip = '';
let media: Analysis['media'];

async function probeMedia(path: string): Promise<Analysis['media']> {
  const facts = await createFfprobeMediaProbe({ runner, ffprobe }).probe({ path });
  if (!facts.ok) throw new Error(facts.error.message);
  const info = buildMediaInfo({ path, facts: facts.value, file: { sizeBytes: 1, sha256: 'a' } });
  if (!info.ok) throw new Error(info.error.message);
  return info.value;
}

function maskerWith(helper: string) {
  return createAppleVisionMasker({
    runner,
    ffmpeg,
    ffprobe,
    helper,
    fs: createNodeWorkFs(),
    platform: 'darwin',
  });
}

async function maskWith(name: FakeHelper | 'missing', outName: string) {
  const helper = name === 'missing' ? join(dir, 'no-such-helper') : writeFakeHelper(dir, name);
  const outDir = join(dir, outName);
  const result = await maskerWith(helper).mask({ input: clip, outDir, media });
  return { result, maskPath: join(outDir, 'person-mask.mkv'), helper };
}

describe.skipIf(bin.ffmpeg === undefined || bin.ffprobe === undefined)(
  'AppleVisionMasker with fake helpers',
  () => {
    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), 'rs-masker-'));
      clip = makeClip({ ffmpeg, path: join(dir, 'clip.mp4'), seconds: 2, size: '320x240' });
      media = await probeMedia(clip);
    });
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it.skipIf(NO_SCRIPT_HELPERS)(
      'writes a mask with one frame per grid frame when the helper succeeds',
      async () => {
        const { result, maskPath } = await maskWith('ok', 'ok');
        expect(result).toEqual({ ok: true, value: 'ready' });
        expect(existsSync(maskPath)).toBe(true);
      },
    );

    it.skipIf(NO_SCRIPT_HELPERS).each([
      ['io', 'MASK_FAILED'],
      ['oldMacos', 'UNSUPPORTED_OS'],
      ['truncated', 'MASK_FAILED'],
      ['vision', 'MASK_FAILED'],
      ['exit137', 'HELPER_BLOCKED'],
      ['killed', 'HELPER_BLOCKED'],
    ] as const)('maps the %s helper to %s and leaves no mask file', async (name, code) => {
      const { result, maskPath } = await maskWith(name, name);
      expect(!result.ok && result.error.code).toBe(code);
      expect(existsSync(maskPath)).toBe(false);
    });

    it('maps the missing helper to TOOL_MISSING and leaves no mask file', async () => {
      const { result, maskPath } = await maskWith('missing', 'missing');
      expect(!result.ok && result.error.code).toBe('TOOL_MISSING');
      expect(existsSync(maskPath)).toBe(false);
    });

    it.skipIf(NO_SCRIPT_HELPERS)(
      'gives the xattr hint with the helper path when Gatekeeper kills it',
      async () => {
        const { result, helper } = await maskWith('exit137', 'hint');
        expect(!result.ok && result.error.hint).toBe(`xattr -d com.apple.quarantine ${helper}`);
      },
    );

    it.skipIf(NO_SCRIPT_HELPERS)(
      'kills all three processes on abort and removes the partial mask',
      async () => {
        const helper = writeFakeHelper(dir, 'slow');
        const outDir = join(dir, 'abort');
        const controller = new AbortController();
        setTimeout(() => {
          controller.abort();
        }, 300);
        const started = Date.now();
        const result = await maskerWith(helper).mask({
          input: clip,
          outDir,
          media,
          signal: controller.signal,
        });
        expect(!result.ok && result.error.code).toBe('ABORTED');
        expect(Date.now() - started).toBeLessThan(5000);
        expect(existsSync(join(outDir, 'person-mask.mkv'))).toBe(false);
      },
    );

    it.skipIf(NO_SCRIPT_HELPERS)(
      'masks a 90° rotated clip in display orientation (upright, sides swapped)',
      async () => {
        const rotated = makeClip({
          ffmpeg,
          path: join(dir, 'rotated.mp4'),
          seconds: 1,
          size: '320x240',
          rotation: 90,
        });
        const rotatedMedia = await probeMedia(rotated);
        expect([rotatedMedia.width, rotatedMedia.height, rotatedMedia.rotation]).toEqual([
          240, 320, 270,
        ]);
        const outDir = join(dir, 'rotated-out');
        const helper = writeFakeHelper(dir, 'ok');
        const result = await maskerWith(helper).mask({
          input: rotated,
          outDir,
          media: rotatedMedia,
        });
        expect(result).toEqual({ ok: true, value: 'ready' });
        const mask = join(outDir, 'person-mask.mkv');
        expect(probeSize(mask)).toEqual([240, 320]);
        // The fake helper copies the green channel, so the mask must equal ffmpeg's own upright
        // decode of the clip (which applies the display matrix).
        const fromMask = firstGrayFrame(mask);
        const upright = firstGrayFrame(rotated, [
          '-vf',
          'scale=240:320:flags=bilinear,format=gbrp,extractplanes=g',
        ]);
        expect(meanAbsDiff(fromMask, upright)).toBeLessThan(4);
      },
    );

    it.skipIf(NO_SCRIPT_HELPERS)(
      'snaps a variable-rate clip onto its frame grid (one mask frame per grid frame)',
      async () => {
        const raw = makeClip({ ffmpeg, path: join(dir, 'cfr.mp4'), seconds: 3, size: '320x240' });
        const vfr = join(dir, 'vfr.mp4');
        execFileSync(ffmpeg, [
          ...['-v', 'error', '-y', '-i', raw],
          ...['-vf', "select='lt(n,30)+not(mod(n,3))'", '-fps_mode', 'vfr', vfr],
        ]);
        const vfrMedia = await probeMedia(vfr);
        const helper = writeFakeHelper(dir, 'ok');
        const outDir = join(dir, 'vfr-out');
        const result = await maskerWith(helper).mask({ input: vfr, outDir, media: vfrMedia });
        expect(result).toEqual({ ok: true, value: 'ready' });
      },
    );

    it.skipIf(NO_SCRIPT_HELPERS)(
      'accepts a mask for a clip whose audio runs a second past the last video frame',
      async () => {
        const longAudio = makeClip({
          ffmpeg,
          path: join(dir, 'long-audio.mp4'),
          seconds: 2,
          size: '320x240',
          withAudio: true,
          audioSeconds: 3,
        });
        const longMedia = await probeMedia(longAudio);
        expect(longMedia.durationMs).toBeGreaterThan(2900);
        const helper = writeFakeHelper(dir, 'ok');
        const outDir = join(dir, 'long-audio-out');
        const result = await maskerWith(helper).mask({
          input: longAudio,
          outDir,
          media: longMedia,
        });
        expect(result).toEqual({ ok: true, value: 'ready' });
        expect(probeFrames(join(outDir, 'person-mask.mkv'))).toBe(60);
      },
    );

    it('reports unavailable without running anything off macOS', async () => {
      const masker = createAppleVisionMasker({
        runner,
        ffmpeg,
        ffprobe,
        helper: join(dir, 'no-such-helper'),
        fs: createNodeWorkFs(),
        platform: 'linux',
      });
      const result = await masker.mask({ input: clip, outDir: join(dir, 'linux'), media });
      expect(result).toEqual({ ok: true, value: 'unavailable' });
    });
  },
);

function probeSize(path: string): number[] {
  const out = execFileSync(ffprobe, [
    ...['-v', 'error', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=width,height', '-of', 'csv=p=0', path],
  ]);
  return out.toString().trim().split(',').map(Number);
}

function firstGrayFrame(path: string, filters: string[] = []): Buffer {
  return execFileSync(ffmpeg, [
    ...['-v', 'error', '-i', path, ...filters, '-frames:v', '1'],
    ...['-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
  ]);
}

function meanAbsDiff(a: Buffer, b: Buffer): number {
  expect(a.length).toBe(b.length);
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return total / a.length;
}

function probeFrames(path: string): number {
  const out = execFileSync(ffprobe, [
    ...['-v', 'error', '-count_frames', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', path],
  ]);
  return Number(out.toString().trim());
}
