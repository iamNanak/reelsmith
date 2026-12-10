import { describe, expect, it } from 'vitest';
import type { CutEdge } from './output-qa-command.js';
import type { QaLog } from './output-qa-log.js';
import { outputWarnings, type QaContext } from './output-qa.js';

const EMPTY: QaLog = { black: [], silent: [], frameDiffs: [], edgePeaks: [] };

/** 25 fps frame differences: moving (0.2) except a held stretch (0.01) from `fromMs` to `toMs`. */
function diffs(fromMs: number, toMs: number) {
  return Array.from({ length: 500 }, (_, i) => {
    const ms = i * 40;
    return { ms, diff: ms >= fromMs && ms < toMs ? 0.01 : 0.2 };
  });
}
const CTX: QaContext = {
  durationMs: 20_000,
  expectSound: true,
  edges: [],
  size: { width: 1080, height: 1920 },
};

const codes = (log: Partial<QaLog>, ctx: Partial<QaContext> = {}): string[] =>
  outputWarnings({ ...EMPTY, ...log }, { ...CTX, ...ctx }).map((w) => w.code);

describe('outputWarnings: picture', () => {
  it('a clean reel has no warnings', () => {
    expect(codes({})).toEqual([]);
  });

  it('black from the first frame is a lead-in; two frames is enough, one is not', () => {
    expect(codes({ black: [{ startMs: 0, endMs: 80 }] })).toEqual(['OUTPUT_BLACK_LEAD']);
    expect(codes({ black: [{ startMs: 0, endMs: 40 }] })).toEqual([]);
  });

  it('black mid-reel counts from 250 ms; at the end only from 1 s (a fade out)', () => {
    expect(codes({ black: [{ startMs: 5000, endMs: 5250 }] })).toEqual(['OUTPUT_BLACK']);
    expect(codes({ black: [{ startMs: 5000, endMs: 5200 }] })).toEqual([]);
    expect(codes({ black: [{ startMs: 19_400, endMs: 20_000 }] })).toEqual([]);
    expect(codes({ black: [{ startMs: 18_900, endMs: 20_000 }] })).toEqual(['OUTPUT_BLACK']);
  });

  it('lists the times of every black stretch, and counts past four', () => {
    const black = [1, 3, 5, 7, 9, 11].map((s) => ({ startMs: s * 1000, endMs: s * 1000 + 500 }));
    const [warning] = outputWarnings({ ...EMPTY, black }, CTX);
    expect(warning?.message).toContain('1.0 s, 3.0 s, 5.0 s, 7.0 s and 2 more');
    const two = outputWarnings({ ...EMPTY, black: black.slice(0, 2) }, CTX)[0];
    expect(two?.message).toContain('at 1.0 s and 3.0 s.');
  });

  it('a held card or picture the plan shows full-screen is not a freeze', () => {
    const frameDiffs = diffs(4000, 7000);
    const held = [{ startMs: 3800, endMs: 6800 }];
    expect(codes({ frameDiffs }, { held })).toEqual([]);
    // A freeze running well past the card is still reported.
    expect(codes({ frameDiffs }, { held: [{ startMs: 3800, endMs: 5000 }] })).toEqual([
      'OUTPUT_FROZEN',
    ]);
  });

  it('a freeze counts only with a second of sound under it, and never over black', () => {
    const frameDiffs = diffs(4000, 6000);
    expect(codes({ frameDiffs })).toEqual(['OUTPUT_FROZEN']);
    const silent = [{ startMs: 4500, endMs: 6000 }];
    expect(codes({ frameDiffs, silent })).toEqual(['OUTPUT_SILENCE']);
    const black = [{ startMs: 4000, endMs: 6000 }];
    expect(codes({ frameDiffs, black })).toEqual(['OUTPUT_BLACK']);
    // Black opening, then captions over black: the lead-in warning covers it.
    const lead = { frameDiffs: diffs(0, 1200), black: [{ startMs: 0, endMs: 400 }] };
    expect(codes(lead)).toEqual(['OUTPUT_BLACK_LEAD']);
  });

  it('names where the picture freezes', () => {
    const [warning] = outputWarnings({ ...EMPTY, frameDiffs: diffs(4000, 6000) }, CTX);
    expect(warning?.message).toContain('at 4.0 s');
  });

  it('bars found in the reel are reported with the picture size', () => {
    const band = { x: 0, y: 656, width: 1080, height: 608 };
    const [warning] = outputWarnings(EMPTY, { ...CTX, band });
    expect(warning?.code).toBe('OUTPUT_LETTERBOX');
    expect(warning?.message).toContain('1080×608 of the 1080×1920 frame');
  });
});

describe('outputWarnings: sound', () => {
  const silent = [{ startMs: 8000, endMs: 10_000 }];

  it('silence is reported only when the reel should sound', () => {
    expect(codes({ silent })).toEqual(['OUTPUT_SILENCE']);
    expect(codes({ silent }, { expectSound: false })).toEqual([]);
  });

  /* A cut at 3 s: the outgoing side ends at source sample 144 000, the incoming starts later. */
  const edges: CutEdge[] = [
    { cutMs: 3000, side: 'out', startSample: 141_120, endSample: 144_000 },
    { cutMs: 3000, side: 'in', startSample: 240_000, endSample: 242_880 },
  ];
  const peaks = (outDb: number, inDb: number) => [
    { sample: 143_520, db: outDb },
    { sample: 240_000, db: inDb },
  ];

  it('a cut is in sound when an edge peaks within 24 dB of the source peak', () => {
    const log = { sourcePeakDb: -3, edgePeaks: peaks(-20, -60) };
    expect(codes(log, { edges })).toEqual(['CUT_IN_SOUND']);
    const [warning] = outputWarnings({ ...EMPTY, ...log }, { ...CTX, edges });
    expect(warning?.message).toContain('The cut at 3.0 s lands in sound');
  });

  it('a cut in the pause is fine, and so is room tone under the -45 dB floor', () => {
    expect(codes({ sourcePeakDb: -3, edgePeaks: peaks(-40, -50) }, { edges })).toEqual([]);
    expect(codes({ sourcePeakDb: -15, edgePeaks: peaks(-46, -46) }, { edges })).toEqual([]);
  });

  it('peaks outside every edge window, or no source peak, give no cut warning', () => {
    const far = [{ sample: 100_000, db: -1 }];
    expect(codes({ sourcePeakDb: -3, edgePeaks: far }, { edges })).toEqual([]);
    expect(codes({ edgePeaks: peaks(-1, -1) }, { edges })).toEqual([]);
  });
});
