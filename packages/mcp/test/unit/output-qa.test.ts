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

/** 40 words, one every 500 ms: a 20 s reel. */
const words = Array.from({ length: 40 }, (_, i) => ({
  i,
  text: `w${String(i)}`,
  range: { startMs: i * 500, endMs: i * 500 + 400 },
  confidence: 0.9,
  filler: false,
}));
const analysis = {
  id: 'an-1',
  media: { durationMs: 20_000 },
  transcript: { words },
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

describe('outputQa face-circle budgets', () => {
  const circle = {
    ...plan,
    canvases: ['9:16', '1:1'] as ('9:16' | '1:1')[],
    visuals: [
      {
        id: 'v1',
        template: 'steps-list',
        anchor: { startWord: 4, endWord: 18 },
        layout: 'face-circle' as const,
        data: {},
        theme: 'style-default' as const,
      },
    ],
  };
  const codesOn = async (canvas: '9:16' | '1:1') => {
    const work = { loadFaceTrack: () => Promise.resolve(undefined) };
    const issues = await outputQa(
      { work },
      { plan: circle, analysis, canvas, report: report(20_000) },
    );
    return issues.map((i) => i.code);
  };

  it('counts a face-circle as full-screen only on the canvas that draws it so', async () => {
    expect(await codesOn('9:16')).not.toContain('FULL_SCREEN_SHARE_HIGH');
    expect(await codesOn('1:1')).toContain('FULL_SCREEN_SHARE_HIGH');
  });
});
