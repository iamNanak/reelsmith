import { engineError, StyleProfileSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  createFakeCaptionText,
  createFakeReelMedia,
  type FakeReel,
} from '../../src/adapters/fake-reel-media.adapter.js';
import { createUnavailableCaptionText } from '../../src/adapters/unavailable-caption-text.adapter.js';
import type { CloneDeps } from '../../src/application/clone-deps.js';
import { createCloner } from '../../src/application/learn-style.js';
import type { CaptionTextReader } from '../../src/ports/caption-text.port.js';
import { backgroundFrame, clickTrack, drawCaption, sceneScores } from '../synthetic.js';

const SECONDS = 20;

/** A 20 s reel at 30 fps with a cut every 4 s, captions at 0.7 and a 120 bpm beat. */
function reel(seed: number, overrides: Partial<FakeReel> = {}): FakeReel {
  return {
    facts: { durationMs: SECONDS * 1000, hasVideo: true, hasAudio: true },
    scores: sceneScores({
      seconds: SECONDS,
      fps: 30,
      spikes: { 120: 0.5, 240: 0.13, 360: 0.7, 480: 0.4 },
    }),
    frames: Array.from({ length: 8 }, (_, index) =>
      drawCaption(backgroundFrame(216, 384, seed + index), { yFraction: 0.7 }),
    ),
    pcm: clickTrack({ bpm: 120, seconds: SECONDS, sampleRate: 11_025 }),
    ...overrides,
  };
}

function deps(reels: Record<string, FakeReel>, captionText?: CaptionTextReader): CloneDeps {
  return {
    ...createFakeReelMedia(reels),
    captionText: captionText ?? createUnavailableCaptionText(),
  };
}

const three = { '/r/a.mp4': reel(1), '/r/b.mp4': reel(20), '/r/c.mp4': reel(40) };
const request = { files: Object.keys(three), id: 'creator-x', name: 'Creator X' };

describe('learnStyle', () => {
  it('learns cut pace, caption placement and tempo from three reels', async () => {
    const result = await createCloner(deps(three)).learnStyle(request);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(StyleProfileSchema.parse(result.value.profile)).toEqual({
      version: 1,
      id: 'creator-x',
      name: 'Creator X',
      reels: 3,
      cuts: { perMinute: 12, medianShotMs: 4000 },
      captions: { yFraction: expect.closeTo(0.7, 1) as number, case: 'mixed' },
      music: { present: true, bpm: expect.closeTo(120, 0) as number },
    });
    expect(result.value.warnings.map((issue) => issue.code)).toEqual(['CAPTION_CASE_UNKNOWN']);
    expect(result.value.reels[0]).toMatchObject({ path: '/r/a.mp4', cuts: 4, captionFrames: 8 });
  });

  it('reads caption case and words per line from an OCR reader when one is installed', async () => {
    const ocr = createFakeCaptionText([
      { text: 'NO WAY THIS', yFraction: 0.7 },
      { text: 'ACTUALLY WORKS', yFraction: 0.7 },
    ]);
    const result = await createCloner(deps(three, ocr)).learnStyle(request);
    expect(result.ok && result.value.profile.captions).toMatchObject({
      case: 'upper',
      wordsPerLine: 3,
    });
    expect(result.ok && result.value.warnings).toEqual([]);
  });

  it('skips files it cannot use, with a warning each, and warns about too few reels', async () => {
    const reels = {
      '/r/a.mp4': reel(1),
      '/r/voice.m4a': reel(2, { facts: { durationMs: 5000, hasVideo: false, hasAudio: true } }),
    };
    const files = ['/r/a.mp4', '/r/voice.m4a', '/r/gone.mp4'];
    const result = await createCloner(deps(reels)).learnStyle({ ...request, files });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.value.profile.reels).toBe(1);
    const codes = result.value.warnings.map((issue) => `${issue.code}:${issue.path}`);
    expect(codes).toEqual([
      'CLIP_NO_VIDEO:files[1]',
      'CLIP_NOT_FOUND:files[2]',
      'FEW_REELS:files',
      'CAPTION_CASE_UNKNOWN:captions.case',
    ]);
  });

  it('reports no music and default captions for silent reels without text', async () => {
    const quiet = reel(1, {
      facts: { durationMs: SECONDS * 1000, hasVideo: true, hasAudio: false },
      frames: [backgroundFrame(216, 384)],
    });
    const result = await createCloner(deps({ '/r/q.mp4': quiet })).learnStyle({
      ...request,
      files: ['/r/q.mp4'],
    });
    expect(result.ok && result.value.profile.music).toEqual({ present: false });
    expect(result.ok && result.value.profile.captions.yFraction).toBe(0.7);
    expect(result.ok && result.value.warnings.map((issue) => issue.code)).toContain(
      'CAPTIONS_NOT_FOUND',
    );
  });

  it('fails when no file can be measured', async () => {
    const result = await createCloner(deps({})).learnStyle({ ...request, files: ['/r/x.mp4'] });
    expect(!result.ok && result.error.map((issue) => issue.code)).toEqual([
      'CLIP_NOT_FOUND',
      'NO_USABLE_REELS',
    ]);
  });

  it('stops at once when ffmpeg is missing', async () => {
    const missing = engineError('TOOL_MISSING', 'ffmpeg was not found.', 'brew install ffmpeg');
    const reels = { ...three, '/r/a.mp4': reel(1, { error: missing }) };
    const result = await createCloner(deps(reels)).learnStyle(request);
    expect(!result.ok && result.error).toEqual([
      {
        severity: 'error',
        code: 'TOOL_MISSING',
        path: 'files[0]',
        message: '/r/a.mp4: ffmpeg was not found.',
        hint: 'brew install ffmpeg',
      },
    ]);
  });

  it('checks the request before reading any file', async () => {
    let probes = 0;
    const counting = deps(three);
    const spy: CloneDeps = {
      ...counting,
      probe: {
        probe: (req) => {
          probes += 1;
          return counting.probe.probe(req);
        },
      },
    };
    const result = await createCloner(spy).learnStyle({ ...request, id: 'NOT VALID' });
    expect(!result.ok && result.error.map((issue) => issue.code)).toEqual(['INVALID_PROFILE']);
    expect(probes).toBe(0);
  });
});
