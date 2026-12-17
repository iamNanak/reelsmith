import { ok, parseEditPlan, type Analysis, type RenderReport } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { outputQa } from '../../src/application/output-qa.js';

const plan = (() => {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
})();

const analysis = {
  id: 'an-1',
  media: { durationMs: 20_000 },
  transcript: { words: [] },
} as unknown as Analysis;

function report(durationMs: number): RenderReport {
  return {
    version: 1,
    outputPath: '/reels/take.mp4',
    durationMs,
    frameRate: { num: 25, den: 1 },
    frames: 0,
    captionEvents: [],
    cueEvents: [],
    stageMs: {},
    issues: [],
  };
}

async function asked(durationMs: number, p = plan): Promise<number[][]> {
  const calls: number[][] = [];
  const pixels = {
    read: (req: { atMs: readonly number[] }) => {
      calls.push([...req.atMs]);
      return Promise.resolve(ok([]));
    },
  };
  const work = { loadFaceTrack: () => Promise.resolve(undefined) };
  await outputQa(
    { work, pixels },
    { plan: p, analysis, canvas: '9:16', report: report(durationMs) },
  );
  return calls;
}

describe('outputQa loop check', () => {
  it('reads frame 0 and one frame before the end of a reel under 15 s', async () => {
    expect(await asked(9000)).toEqual([[0, 8960]]);
  });

  it('skips the loop check when the plan has a hook card (frame 0 is the cover)', async () => {
    const withHook = {
      ...plan,
      style: { ...plan.style, slots: { hook: { text: 'Wait for it' } } },
    };
    expect(await asked(9000, withHook)).toEqual([]);
  });

  it('skips reels of 15 s or more', async () => {
    expect(await asked(15_000)).toEqual([]);
  });
});
