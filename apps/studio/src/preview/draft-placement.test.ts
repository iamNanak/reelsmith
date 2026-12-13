import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { placementOf, windowSlackSec } from './draft-placement.js';

interface ContractCase {
  readonly name: string;
  readonly windows: readonly {
    readonly window: number;
    readonly ask: { readonly startMs: number; readonly endMs: number };
    readonly reply: { startMs: number; fps: number; frameCount: number; firstFrame: number };
  }[];
}

const FIXTURE = new URL('../../../../tests/contracts/render-draft-replies.json', import.meta.url);
const { cases } = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { cases: ContractCase[] };

describe('placementOf, on real render_draft replies', () => {
  it.each(cases)(
    '$name: each window goes at its startMs, never firstFrame / fps',
    ({ windows }) => {
      for (const { ask, reply } of windows) {
        const placed = placementOf(reply, ask);
        expect(placed?.startSec).toBeCloseTo(reply.startMs / 1000, 9);
        expect(placed?.fps).toBe(reply.fps);
      }
    },
  );

  it('the QA clip: window 1 starts at 6.006 s, where firstFrame / fps said 12.012 s', () => {
    const qa = cases[0]?.windows[1];
    expect(qa?.reply.firstFrame).toBe(180);
    expect(placementOf(qa?.reply ?? {}, qa?.ask ?? { startMs: 0, endMs: 0 })?.startSec).toBe(6.006);
  });
});

describe('placementOf refuses a reply that does not fit its window', () => {
  const range = { startMs: 6000, endMs: 12_000 };
  const good = { startMs: 6006, fps: 15000 / 1001, frameCount: 90 };

  it('placed at twice its time', () => {
    expect(placementOf({ ...good, startMs: 12_012 }, range)).toBeUndefined();
  });

  it('starting before its window', () => {
    expect(placementOf({ ...good, startMs: 5900 }, range)).toBeUndefined();
  });

  it('ending more than a frame short of its window', () => {
    expect(placementOf({ ...good, frameCount: 80 }, range)).toBeUndefined();
  });

  it('missing or nonsense numbers', () => {
    expect(placementOf({ fps: good.fps, frameCount: 90 }, range)).toBeUndefined();
    expect(placementOf({ ...good, fps: 0 }, range)).toBeUndefined();
    expect(placementOf({ ...good, frameCount: Number.NaN }, range)).toBeUndefined();
  });

  it('accepts a fractional start one draft frame late', () => {
    expect(placementOf({ ...good, startMs: 6039.039 }, range)?.startSec).toBeCloseTo(6.039039, 9);
  });
});

describe('windowSlackSec', () => {
  it('is 0.1 s at usual rates and more than one frame at slow ones', () => {
    expect(windowSlackSec(15000 / 1001)).toBeCloseTo(0.1, 6);
    expect(windowSlackSec(5)).toBeCloseTo(0.21, 6);
  });
});
