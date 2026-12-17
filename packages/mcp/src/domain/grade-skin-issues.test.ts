import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type FaceTrack,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { gradeSkinIssues } from './grade-skin-issues.js';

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

function plan(grade: Record<string, unknown>, over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    grade,
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

/** A sample every 100 ms over 20 s, with the given box (or none). */
function face(w: number, h: number, hasBox = true): FaceTrack {
  return {
    version: 1,
    samples: Array.from({ length: 200 }, (_, k) => ({
      atMs: k * 100,
      ...(hasBox ? { box: { x: 0.3, y: 0.2, w, h } } : {}),
    })),
  };
}

const run = (p: EditPlan, faceTrack: FaceTrack | undefined) =>
  gradeSkinIssues({ plan: p, analysis: ANALYSIS, faceTrack });

const RANGE = { anchor: { startWord: 4, endWord: 10 }, lutId: 'teal-orange', strength: 0.9 };

describe('gradeSkinIssues', () => {
  it('warns on a strong base grade over a big face', () => {
    const out = run(plan({ lutId: 'teal-orange', strength: 0.9 }), face(0.3, 0.4));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      severity: 'warning',
      code: 'GRADE_STRONG_ON_SKIN',
      path: 'grade.strength',
    });
  });

  it('is silent for a mild strength, the neutral look or a small face', () => {
    expect(run(plan({ lutId: 'teal-orange', strength: 0.5 }), face(0.3, 0.4))).toEqual([]);
    expect(run(plan({ lutId: 'neutral', strength: 0.9 }), face(0.3, 0.4))).toEqual([]);
    expect(run(plan({ lutId: 'teal-orange', strength: 0.9 }), face(0.2, 0.3))).toEqual([]);
  });

  it('warns on a strong range where the face is big', () => {
    const out = run(plan({ lutId: 'neutral', strength: 0, ranges: [RANGE] }), face(0.3, 0.4));
    expect(out).toHaveLength(1);
    expect(out[0]?.path).toBe('grade.ranges.0.strength');
  });

  it('only looks at the samples inside the range', () => {
    const track = face(0.3, 0.4);
    const small: FaceTrack = {
      ...track,
      samples: track.samples.map((s) =>
        s.atMs >= 1500 && s.atMs < 6000 ? { atMs: s.atMs, box: { x: 0, y: 0, w: 0.1, h: 0.1 } } : s,
      ),
    };
    expect(run(plan({ lutId: 'neutral', strength: 0, ranges: [RANGE] }), small)).toEqual([]);
  });

  it('ignores footage a cut removes', () => {
    const track = face(0.1, 0.1);
    const bigInCut: FaceTrack = {
      ...track,
      samples: track.samples.map((s) =>
        s.atMs >= 2000 && s.atMs < 18_000
          ? { atMs: s.atMs, box: { x: 0, y: 0, w: 0.4, h: 0.4 } }
          : s,
      ),
    };
    const strong = { lutId: 'teal-orange', strength: 0.9 };
    expect(run(plan(strong), bigInCut)).toHaveLength(1);
    const cuts = [{ id: 'cut-1', range: { startMs: 2000, endMs: 18_000 }, reason: 'dead-air' }];
    expect(run(plan(strong, { cuts }), bigInCut)).toEqual([]);
  });

  it('skips samples with no box in the median', () => {
    const track = face(0.3, 0.4);
    // Seven in ten samples saw no face; counted as zero area they would hide the big face.
    const sparse: FaceTrack = {
      ...track,
      samples: track.samples.map((s, k) => (k % 10 < 7 ? { atMs: s.atMs } : s)),
    };
    expect(run(plan({ lutId: 'teal-orange', strength: 0.9 }), sparse)).toHaveLength(1);
  });

  it('reads an omitted strength as 1 and warns', () => {
    const p = plan({ lutId: 'teal-orange' });
    expect(p.grade?.strength).toBe(1);
    const out = run(p, face(0.3, 0.4));
    expect(out).toHaveLength(1);
    expect(out[0]?.message).toContain('strength 1 ');
  });

  it('is silent without a face track or without any box', () => {
    const p = plan({ lutId: 'teal-orange', strength: 0.9 });
    expect(run(p, undefined)).toEqual([]);
    expect(run(p, face(0.3, 0.4, false))).toEqual([]);
  });
});
