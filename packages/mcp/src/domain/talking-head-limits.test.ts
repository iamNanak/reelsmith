import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type FaceTrack,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { findLookAways } from './look-aways.js';
import { talkingHeadIssues } from './talking-head-limits.js';

/** 40 words, one every 500 ms: a 20 s reel. */
const WORDS: TranscriptWord[] = Array.from({ length: 40 }, (_, i) => ({
  i,
  text: `w${String(i)}`,
  range: { startMs: i * 500, endMs: i * 500 + 400 },
  confidence: 0.9,
  filler: false,
}));
const ANALYSIS = {
  id: 'an-1',
  media: { durationMs: 20_000 },
  transcript: { words: WORDS },
} as unknown as Analysis;

function plan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const visual = (id: string, [startWord, endWord]: [number, number], layout = 'full-screen') => ({
  id,
  template: 'stat-counter',
  anchor: { startWord, endWord },
  layout,
  data: {},
});

function issues(p: EditPlan, faceTrack?: FaceTrack) {
  return talkingHeadIssues({
    plan: p,
    analysis: ANALYSIS,
    ...(faceTrack === undefined ? {} : { faceTrack }),
  });
}

const codes = (p: EditPlan, faceTrack?: FaceTrack) => issues(p, faceTrack).map((i) => i.code);

/** A face sample every 100 ms; `away` ranges have no face, `turned` ranges a narrow box. */
function track(away: [number, number][] = [], turned: [number, number][] = []): FaceTrack {
  const inside = (t: number, ranges: [number, number][]) =>
    ranges.some(([a, b]) => t >= a && t < b);
  return {
    version: 1,
    samples: Array.from({ length: 200 }, (_, k) => {
      const atMs = k * 100;
      if (inside(atMs, away)) return { atMs };
      const w = inside(atMs, turned) ? 0.2 * Math.cos((25 * Math.PI) / 180) : 0.2;
      return { atMs, box: { x: 0.4, y: 0.3, w, h: 0.2 } };
    }),
  };
}

describe('talkingHeadIssues', () => {
  it('says nothing about a restrained reel', () => {
    const calm = plan({
      visuals: [visual('v1', [4, 7]), visual('v2', [20, 22], 'lower-plate')],
      camera: { moves: [{ id: 'p1', range: { startMs: 0, endMs: 2000 } }] },
    });
    expect(codes(calm, track())).toEqual([]);
  });

  it('warns when full-screen visuals take over the reel and hide the face', () => {
    const heavy = plan({ visuals: [visual('v1', [4, 20])] });
    expect(codes(heavy)).toEqual(['FULL_SCREEN_SHARE_HIGH', 'FACE_SHARE_LOW']);
    expect(issues(heavy)[0]?.hint).toContain('visuals[0] (v1)');
  });

  it('counts inserts and punch-ins per reel', () => {
    const busy = plan({
      visuals: [4, 10, 16, 22].map((w, k) => visual(`v${String(k)}`, [w, w], 'lower-plate')),
      camera: {
        moves: [0, 8, 16, 24].map((w, k) => ({
          id: `m${String(k)}`,
          kind: 'punch-in',
          range: { startMs: w * 500, endMs: w * 500 + 3000 },
        })),
      },
    });
    expect(codes(busy)).toEqual(['INSERTS_TOO_MANY', 'PUNCH_INS_TOO_MANY']);
  });

  it('counts only comic punch-ins, not slow zooms or short accents', () => {
    const kinds = ['punch-in', 'zoom', 'punch-in', 'zoom', 'punch-in', 'zoom'];
    const moves = kinds.map((kind, k) => ({
      id: `b${String(k)}`,
      kind,
      range: { startMs: k * 3000, endMs: k * 3000 + 3000 },
    }));
    const accents = [2500, 8500, 14_500].map((startMs, k) => ({
      id: `a${String(k)}`,
      kind: k === 0 ? 'hit' : 'punch',
      range: { startMs, endMs: startMs + 400 },
    }));
    const sorted = [...moves, ...accents].sort((a, b) => a.range.startMs - b.range.startMs);
    expect(codes(plan({ camera: { moves: sorted } }))).toEqual([]);
  });

  it('keeps the hook clear and the face on screen between cutaways', () => {
    const crowded = plan({
      visuals: [visual('v1', [0, 1], 'split'), visual('v2', [6, 7]), visual('v3', [9, 10])],
    });
    const found = issues(crowded).map((i) => [i.code, i.path]);
    expect(found).toEqual([
      ['HOOK_COVERED', 'visuals[0].anchor'],
      ['CUTAWAYS_TOO_CLOSE', 'visuals[2]'],
    ]);
  });

  it('counts a face-circle visual as a cutaway', () => {
    const crowded = plan({
      visuals: [visual('v1', [6, 7], 'face-circle'), visual('v2', [9, 10], 'face-circle')],
    });
    expect(issues(crowded).map((i) => [i.code, i.path])).toEqual([
      ['CUTAWAYS_TOO_CLOSE', 'visuals[1]'],
    ]);
  });

  it('counts a face-circle drawn full-screen on some canvas as full-screen', () => {
    const long = plan({ visuals: [visual('v1', [4, 18], 'face-circle')] });
    expect(codes(long)).not.toContain('FULL_SCREEN_SHARE_HIGH');
    const fallen = talkingHeadIssues({ plan: long, analysis: ANALYSIS, fullScreen: new Set([0]) });
    expect(fallen.map((i) => i.code)).toContain('FULL_SCREEN_SHARE_HIGH');
    expect(fallen.find((i) => i.code === 'FULL_SCREEN_SHARE_HIGH')?.hint).toContain(
      'visuals[0] (v1)',
    );
  });

  it('flags a real look-away left on screen, not a blink, and not one under a cutaway', () => {
    const blinkAndAway = track(
      [
        [3000, 3200],
        [10_000, 11_000],
      ],
      [[15_000, 15_500]],
    );
    const [lookAway] = issues(plan(), blinkAndAway);
    expect(lookAway?.code).toBe('LOOKAWAY_UNCOVERED');
    expect(lookAway?.message).toContain('2 real look-aways');
    expect(lookAway?.message).toContain('no face for 1.0 s');
    expect(lookAway?.message).toContain('head turned about 25°');
    const covered = plan({ visuals: [visual('v1', [20, 22]), visual('v2', [30, 31])] });
    expect(codes(covered, blinkAndAway)).toEqual([]);
  });

  it('uses the given limits', () => {
    const one = plan({
      visuals: [visual('v1', [4, 5], 'lower-plate'), visual('v2', [30, 31], 'lower-plate')],
    });
    expect(
      talkingHeadIssues({ plan: one, analysis: ANALYSIS, limits: { maxInserts: 1 } }).map(
        (i) => i.code,
      ),
    ).toEqual(['INSERTS_TOO_MANY']);
  });
});

describe('findLookAways', () => {
  it('joins flagged samples and keeps only look-aways over 0.5 s or 12°', () => {
    const found = findLookAways(track([[1000, 1400]], [[5000, 5100]]), {
      lookAwayMs: 500,
      lookAwayDeg: 12,
    });
    expect(found).toEqual([]);
    const real = findLookAways(track([[1000, 1700]]), { lookAwayMs: 500, lookAwayDeg: 12 });
    expect(real.map((l) => l.range)).toEqual([{ startMs: 1000, endMs: 1700 }]);
  });
});
