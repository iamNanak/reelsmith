import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { craftIssues, keptDurationMs } from './craft-issues.js';
import { reviewLookTimes, reviewRenderLook } from './review-look.js';

const SCRIPT =
  'A 100-minute film just opened across China, not one actor was on set. It is called San Xing@0.6 Dwe,@0.49 a film from Bona. Because the big screen is brutal. Even Vidu leans on 15 references. Consistency is still the fight. Send this to a friend who thinks it is solved.';

/** Words 700 ms apart, so the script runs about 34 s; "text@0.5" sets the confidence. */
function words(): TranscriptWord[] {
  return SCRIPT.split(' ').map((token, i) => {
    const [text = '', confidence = '0.98'] = token.split('@');
    const startMs = i * 700;
    return {
      i,
      text,
      range: { startMs, endMs: startMs + 600 },
      confidence: Number(confidence),
      filler: false,
    };
  });
}

const WORDS = words();
const ANALYSIS = {
  media: { durationMs: WORDS.length * 700 },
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

function codes(p: EditPlan, featuredSlot = true): string[] {
  return craftIssues({ plan: p, analysis: ANALYSIS, featuredSlot }).map((issue) => issue.code);
}

const cue = (id: string, startWord: number, text?: string) => ({
  id,
  anchor: { startWord, endWord: startWord },
  ...(text === undefined ? {} : { text }),
});

const GOOD = {
  captions: {
    enabled: true,
    emphasis: [1, 28, 33],
    replace: [{ from: 'San Xing Dwe', to: 'Sanxingdui' }],
  },
  style: {
    id: 'mural',
    slots: {
      featured: [
        cue('a', 1, '100 MIN'),
        cue('b', 9),
        cue('c', 16),
        cue('d', 28),
        cue('e', 30),
        cue('f', 33),
        cue('g', 39),
        cue('h', 49),
      ],
    },
  },
  audio: { music: { id: 'm', trackId: 'legend-will-rise', duckDb: 12 } },
  camera: {
    moves: [
      { id: 'p', kind: 'punch-in', range: { startMs: 0, endMs: 3000 }, target: 'face', scale: 1.1 },
    ],
  },
};

describe('craftIssues', () => {
  it('says nothing about a plan made the guide way', () => {
    expect(codes(plan(GOOD))).toEqual([]);
  });

  it('flags a lazy plan: glue emphasis, one featured word, no music or camera, misheard name', () => {
    const lazy = plan({
      captions: { enabled: true, emphasis: [19, 32] },
      style: { id: 'mural', slots: { featured: [cue('a', 1)] } },
    });
    expect(codes(lazy)).toEqual([
      'EMPHASIS_GLUE_WORD',
      'FEATURED_SPARSE',
      'MUSIC_MISSING',
      'CAMERA_MISSING',
      'LIKELY_MISHEARD',
    ]);
  });

  it('names the glue words and better words in the emphasis warning', () => {
    const [issue] = craftIssues({
      plan: plan({ captions: { enabled: true, emphasis: [19] } }),
      analysis: ANALYSIS,
      featuredSlot: false,
    });
    expect(issue?.message).toContain('19:a');
    expect(issue?.hint).toContain('1:100-minute');
  });

  it('flags a featured cue whose text is glue', () => {
    const slots = { featured: [...GOOD.style.slots.featured, cue('z', 38, 'THE')] };
    expect(codes(plan({ ...GOOD, style: { id: 'mural', slots } }))).toEqual(['FEATURED_GLUE_WORD']);
  });

  it('skips featured checks for a style with no featured slot', () => {
    expect(codes(plan({ ...GOOD, style: { id: 'plain', slots: {} } }), false)).toEqual([]);
  });

  it('leaves music and camera alone on a short reel', () => {
    const short = plan({
      ...GOOD,
      audio: {},
      camera: undefined,
      cuts: [{ id: 'c', range: { startMs: 3000, endMs: 30_000 }, reason: 'manual' }],
    });
    expect(codes(short)).not.toContain('MUSIC_MISSING');
    expect(codes(short)).not.toContain('CAMERA_MISSING');
  });

  it("takes a name in the user's brand vocabulary as spelled right", () => {
    const lazy = plan({ captions: { enabled: true, emphasis: [1] } });
    const found = (brandTerms: readonly string[]) =>
      craftIssues({ plan: lazy, analysis: ANALYSIS, featuredSlot: false, brandTerms }).map(
        (issue) => issue.code,
      );
    expect(found([])).toContain('LIKELY_MISHEARD');
    expect(found(['San Xing Dwe'])).not.toContain('LIKELY_MISHEARD');
  });

  it('accepts a per-word override as a fix for a misheard name', () => {
    const fixed = plan({
      ...GOOD,
      captions: { enabled: true, emphasis: [1], overrides: [{ word: 17, text: 'Sanxingdui' }] },
    });
    expect(codes(fixed)).not.toContain('LIKELY_MISHEARD');
  });
});

describe('keptDurationMs', () => {
  it('subtracts cuts, overlaps once', () => {
    const cuts = [
      { startMs: 1000, endMs: 3000 },
      { startMs: 2000, endMs: 4000 },
    ];
    expect(keptDurationMs(10_000, cuts)).toBe(7_000);
  });
});

describe('reviewLookTimes', () => {
  const report = (cues: [string, number, number][]) =>
    ({
      cueEvents: cues.map(([slot, startMs, endMs], k) => ({
        slot,
        id: `c${String(k)}`,
        startMs,
        endMs,
      })),
    }) as unknown as Parameters<typeof reviewLookTimes>[0];

  it('looks at the first frame and every cue middle, 8 per call, skipping the hook card', () => {
    const cues = Array.from({ length: 9 }, (_, k): [string, number, number] => [
      'featured',
      k * 4000,
      k * 4000 + 1000,
    ]);
    const batches = reviewLookTimes(report([['hook', 0, 3000], ...cues]));
    expect(batches.map((b) => b.length)).toEqual([8, 2]);
    expect(batches[0]?.slice(0, 3)).toEqual([0, 500, 4500]);
  });

  it('says nothing for a reel with no cues', () => {
    expect(reviewRenderLook(report([]))).toEqual([]);
  });

  it('tells the agent to stop after two rounds', () => {
    expect(reviewRenderLook(report([['featured', 1000, 2000]])).join('')).toContain(
      '2 review rounds',
    );
  });
});
