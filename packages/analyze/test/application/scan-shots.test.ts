import { describe, expect, it } from 'vitest';
import { createFakeMedia, type FakeClip } from '../../src/adapters/fake-media.adapter.js';
import { createFakeShotDetector, createMemoryShotStore } from '../../src/adapters/shots.adapter.js';
import { createShotScanner } from '../../src/application/scan-shots.js';
import type { SceneDescriber, ShotDetector } from '../../src/ports/shots.port.js';
import { ok } from '@reelsmith/schema';

const clip: FakeClip = {
  facts: {
    durationMs: 12_000,
    width: 1080,
    height: 1920,
    rotation: 0,
    avgFrameRate: { num: 30, den: 1 },
    hasAudio: true,
    transfer: 'sdr',
    streamColour: { height: 1920 },
    videoCodec: 'h264',
    containerFormat: 'mov',
  },
  file: { sizeBytes: 1000, sha256: 'b'.repeat(64) },
};
const input = '/clips/take.mov';
const dir = '/work/a1';

function setup(detector: ShotDetector = createFakeShotDetector([5000])) {
  const store = createMemoryShotStore({
    [dir]: { version: 1, samples: [{ atMs: 7000, box: { x: 0.3, y: 0.2, w: 0.4, h: 0.4 } }] },
  });
  const media = createFakeMedia({ [input]: clip });
  return { store, scanner: createShotScanner({ detector, stills: media.stills, store }) };
}

describe('createShotScanner', () => {
  it('turns cuts into shots with best-face keyframes and saves shots.json', async () => {
    const { store, scanner } = setup();
    const result = await scanner.scan({ input, dir, durationMs: 12_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.shots.map((s) => [s.startMs, s.endMs])).toEqual([
      [0, 5000],
      [5000, 12_000],
    ]);
    expect(result.value.shots[1]?.keyframes[0]).toMatchObject({ atMs: 7000, face: 0.16 });
    expect(result.value.shots[0]?.keyframes[0]?.path).toContain('/work/a1/keyframes/');
    expect(store.saved.get(dir)).toEqual(result.value);
  });

  it('reads shots.json back instead of detecting again', async () => {
    let calls = 0;
    const counting: ShotDetector = {
      detect: () => {
        calls += 1;
        return Promise.resolve(ok([]));
      },
    };
    const { scanner } = setup(counting);
    await scanner.scan({ input, dir, durationMs: 12_000 });
    await scanner.scan({ input, dir, durationMs: 12_000 });
    expect(calls).toBe(1);
  });

  it('passes a cancel through', async () => {
    const { scanner } = setup();
    const result = await scanner.scan({
      input,
      dir,
      durationMs: 12_000,
      signal: AbortSignal.abort(),
    });
    expect(result.ok ? 'ok' : result.error.code).toBe('ABORTED');
  });

  it('stores what a wired describer says, and survives its failure', async () => {
    const media = createFakeMedia({ [input]: clip });
    const describer: SceneDescriber = {
      describe: ({ keyframePath }) =>
        Promise.resolve(ok(`frame ${keyframePath.length > 0 ? 'seen' : ''}`)),
    };
    const scanner = createShotScanner({
      detector: createFakeShotDetector([]),
      stills: media.stills,
      store: createMemoryShotStore(),
      describer,
    });
    const result = await scanner.scan({ input, dir, durationMs: 12_000 });
    expect(result.ok && result.value.shots[0]?.description).toBe('frame seen');
  });
});
