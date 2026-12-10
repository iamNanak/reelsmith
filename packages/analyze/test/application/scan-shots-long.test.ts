import { engineError, err, ok, type TimeRange } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeMedia, type FakeClip } from '../../src/adapters/fake-media.adapter.js';
import { createMemoryPartStore } from '../../src/adapters/parts.adapter.js';
import { createMemoryShotStore } from '../../src/adapters/shots.adapter.js';
import { createShotScanner } from '../../src/application/scan-shots.js';
import type { ShotDetector } from '../../src/ports/shots.port.js';

const DURATION_MS = 1_500_000;
const clip: FakeClip = {
  facts: {
    durationMs: DURATION_MS,
    width: 1280,
    height: 720,
    rotation: 0,
    avgFrameRate: { num: 30, den: 1 },
    hasAudio: true,
    transfer: 'sdr',
    streamColour: { height: 720 },
    videoCodec: 'h264',
    containerFormat: 'mov',
  },
  file: { sizeBytes: 1000, sha256: 'c'.repeat(64) },
};
const input = '/videos/podcast.mp4';
const dir = '/work/long';
/** Hard cuts in the source; 599 500 and 1 186 000 sit inside the seams' overlaps. */
const CUTS = [120_000, 599_500, 900_000, 1_186_000, 1_400_000];

/** scdet over a range: it sees cuts inside the window, but never on the window's first frame. */
function windowedDetector(calls: TimeRange[]): ShotDetector {
  return {
    detect: ({ range, signal }) => {
      if (signal?.aborted === true) return Promise.resolve(err(engineError('ABORTED', 'stop')));
      const window = range ?? { startMs: 0, endMs: DURATION_MS };
      calls.push(window);
      return Promise.resolve(ok(CUTS.filter((at) => at > window.startMs && at < window.endMs)));
    },
  };
}

function setup(calls: TimeRange[] = []) {
  const parts = createMemoryPartStore();
  const store = createMemoryShotStore();
  const media = createFakeMedia({ [input]: clip });
  const scanner = createShotScanner({
    detector: windowedDetector(calls),
    stills: media.stills,
    store,
    parts,
  });
  return { scanner, parts, calls };
}

describe('createShotScanner on a long source', () => {
  it('scans overlapping windows and finds each cut once, seams included', async () => {
    const { scanner, calls } = setup();
    const stages: string[] = [];
    const result = await scanner.scan({
      input,
      dir,
      durationMs: DURATION_MS,
      onProgress: (p) => stages.push(p.stage),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(calls).toEqual([
      { startMs: 0, endMs: 600_000 },
      { startMs: 590_000, endMs: 1_190_000 },
      { startMs: 1_180_000, endMs: 1_500_000 },
    ]);
    expect(result.value.shots.slice(1).map((s) => s.startMs)).toEqual(CUTS);
    expect(stages).toEqual(['shots 1/3', 'shots 2/3', 'shots 3/3']);
  });

  it('resumes from the windows already scanned', async () => {
    const { scanner, calls } = setup();
    const controller = new AbortController();
    const stopped = await scanner.scan({
      input,
      dir,
      durationMs: DURATION_MS,
      signal: controller.signal,
      onProgress: (p) => {
        if (p.stage === 'shots 3/3') controller.abort();
      },
    });
    expect(!stopped.ok && stopped.error.code).toBe('ABORTED');
    const before = calls.length;
    const resumed = await scanner.scan({ input, dir, durationMs: DURATION_MS });
    expect(resumed.ok).toBe(true);
    expect(calls.slice(before)).toEqual([{ startMs: 1_180_000, endMs: 1_500_000 }]);
  });
});
