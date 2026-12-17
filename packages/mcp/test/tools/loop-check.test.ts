import { engineError, err, ok } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import type { PixelFrame } from '../../src/domain/broll-qc-pixels.js';
import type { FramePixels } from '../../src/ports/broll-research.port.js';
import { startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

/** A 64×36 frame of one grey level. */
function flat(atMs: number, grey: number): PixelFrame {
  return { atMs, width: 64, height: 36, rgb: new Uint8Array(64 * 36 * 3).fill(grey) };
}

/** Frame reads recorded; `grey(k)` gives the k-th frame's grey level. */
function pixels(asked: number[][], grey: (k: number) => number): FramePixels {
  return {
    probe: () => Promise.resolve(ok({ width: 64, height: 36, durationMs: 1000 })),
    read: (req) => {
      asked.push([...req.atMs]);
      return Promise.resolve(ok(req.atMs.map((atMs, k) => flat(atMs, grey(k)))));
    },
  };
}

async function render(framePixels: FramePixels) {
  h = await startHarness({ overrides: { framePixels } });
  const clipPath = await h.clip('take1.mov', 'original bytes');
  const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
  const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
  const started = await h.call('render', { planId: planned.structured['planId'] });
  return untilDone(h, started.structured['jobId']);
}

describe('render output QA: loop check', () => {
  it('reads the first and last frame of a short reel at width 64', async () => {
    const asked: number[][] = [];
    const done = await render(pixels(asked, () => 120));
    expect(asked).toHaveLength(1);
    const [first, last] = asked[0] ?? [];
    expect(first).toBe(0);
    expect(last).toBeGreaterThan(0);
    expect(done.text).not.toContain('LOOP_MISMATCH');
  });

  it('adds LOOP_MISMATCH with the Output QA prefix when the ends differ', async () => {
    const done = await render(pixels([], (k) => (k === 0 ? 60 : 220)));
    expect(done.text).toContain('Output QA: The last frame looks nothing like the first');
  });

  it('a failed frame read adds nothing and the job still finishes', async () => {
    const failing: FramePixels = {
      probe: () => Promise.resolve(ok({ width: 64, height: 36, durationMs: 1000 })),
      read: () => Promise.resolve(err(engineError('INPUT_CORRUPT', 'bad file'))),
    };
    const done = await render(failing);
    expect(done.structured['state']).toBe('succeeded');
    expect(done.text).not.toContain('last frame looks nothing');
  });

  it('a frame reader that throws never fails the job', async () => {
    const throwing: FramePixels = {
      probe: () => Promise.reject(new Error('boom')),
      read: () => Promise.reject(new Error('boom')),
    };
    const done = await render(throwing);
    expect(done.structured['state']).toBe('succeeded');
  });
});
