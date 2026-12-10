import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeProcessRunner } from '@reelsmith/platform';
import { createFfmpegStillExtractor } from '../../src/adapters/ffmpeg.adapter.js';
import { createFfmpegShotDetector, createFsShotStore } from '../../src/adapters/shots.adapter.js';
import { createShotScanner } from '../../src/application/scan-shots.js';
import { bin, clip } from './env.js';

// The podcast clip has two hard cuts (19.2 s and 28.3 s); talking-head-01 is one shot.
const podcast = clip('podcast-two-speakers-01', 'webm');
const ready = bin.ffmpeg !== undefined && bin.ffprobe !== undefined && podcast !== undefined;
const runner = createNodeProcessRunner();
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';

let work = '';
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-shots-'));
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe.skipIf(!ready)('ffmpeg shot detector (real)', () => {
  it('finds the hard cuts', async () => {
    const detector = createFfmpegShotDetector({ runner, ffmpeg });
    const cuts = await detector.detect({ input: podcast ?? '' });
    expect(cuts.ok && cuts.value.map((ms) => Math.round(ms / 1000))).toEqual([19, 28]);
  });

  it('says CLIP_NOT_FOUND for a missing file', async () => {
    const detector = createFfmpegShotDetector({ runner, ffmpeg });
    const cuts = await detector.detect({ input: join(work, 'nope.mp4') });
    expect(cuts.ok ? 'ok' : cuts.error.code).toBe('CLIP_NOT_FOUND');
  });

  it('writes keyframe JPEGs and shots.json', async () => {
    const scanner = createShotScanner({
      detector: createFfmpegShotDetector({ runner, ffmpeg }),
      stills: createFfmpegStillExtractor({ runner, ffmpeg, ffprobe: bin.ffprobe ?? 'ffprobe' }),
      store: createFsShotStore(),
    });
    const scan = await scanner.scan({ input: podcast ?? '', dir: work, durationMs: 60_006 });
    expect(scan.ok).toBe(true);
    if (!scan.ok) return;
    expect(scan.value.shots).toHaveLength(3);
    const first = scan.value.shots[0]?.keyframes[0]?.path ?? '';
    expect((await stat(first)).size).toBeGreaterThan(1000);
    expect((await stat(join(work, 'shots.json'))).isFile()).toBe(true);
  });
});
