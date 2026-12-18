import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { AnalysisSchema } from './analysis.js';
import { brollIssues } from './analysis-check-broll.js';
import { buildTimeline } from './build-timeline.js';
import type { EditPlanInput } from './edit-plan.js';

/** 20 words, word i at i*1000 ms and 500 ms long, except word 10 (599 ms) and word 11 (600 ms). */
function analysisWith(person: 'none' | 'ready' | 'unavailable' = 'ready') {
  const base = parsedAnalysis();
  return AnalysisSchema.parse({
    ...base,
    media: { ...base.media, durationMs: 21_000 },
    masks: { person },
    transcript: {
      ...base.transcript,
      words: Array.from({ length: 20 }, (_, i) => {
        const startMs = i * 1000;
        const length = ({ 10: 599, 11: 600 } as Record<number, number>)[i] ?? 500;
        return {
          i,
          text: `w${String(i)}`,
          range: { startMs, endMs: startMs + length },
          confidence: 0.9,
          filler: false,
        };
      }),
    },
  });
}

const item = (changes: Record<string, unknown> = {}) => ({
  id: 'b1',
  path: '/p/a.jpg',
  anchor: { startWord: 1, endWord: 3 },
  layout: 'full',
  ...changes,
});

function run(
  input: { broll?: unknown[]; visuals?: unknown[]; cuts?: unknown[] },
  person: 'none' | 'ready' | 'unavailable' = 'ready',
) {
  const analysis = analysisWith(person);
  const plan = parsedPlan({
    cuts: [],
    style: { id: 'billboard' },
    ...input,
  } as unknown as Partial<EditPlanInput>);
  const timeline = buildTimeline(plan, analysis);
  return brollIssues({
    plan,
    timeline,
    masks: analysis.masks,
    wordCount: analysis.transcript.words.length,
  });
}

const cut = (id: string, startMs: number, endMs: number) => ({
  id,
  range: { startMs, endMs },
  reason: 'manual',
});

describe('brollIssues', () => {
  it('reports nothing for a plan without broll', () => {
    expect(run({})).toEqual([]);
  });

  it('accepts a clean item', () => {
    expect(run({ broll: [item()] })).toEqual([]);
  });

  it('WORD_OUT_OF_RANGE at broll[0].anchor.endWord', () => {
    const issues = run({ broll: [item({ anchor: { startWord: 18, endWord: 25 } })] });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'WORD_OUT_OF_RANGE',
        path: 'broll[0].anchor.endWord',
      }),
    ]);
  });

  it('BROLL_WORD_CUT (error) when every anchored word is cut', () => {
    const issues = run({
      broll: [item({ anchor: { startWord: 4, endWord: 5 } })],
      cuts: [cut('c1', 3900, 5900)],
    });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'BROLL_WORD_CUT',
        path: 'broll[0].anchor',
      }),
    ]);
    expect(issues[0]?.message).toContain('b1');
  });

  it('BROLL_TOO_SHORT (error) when the kept window is 599 ms; none at 600 ms', () => {
    const short = run({ broll: [item({ anchor: { startWord: 10, endWord: 10 } })] });
    expect(short).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'BROLL_TOO_SHORT',
        path: 'broll[0].anchor',
      }),
    ]);
    expect(run({ broll: [item({ anchor: { startWord: 11, endWord: 11 } })] })).toEqual([]);
  });

  it('BROLL_OVERLAP (error) on the later item when two windows overlap; none when touching', () => {
    const second = (startWord: number, endWord: number) =>
      item({ id: 'b2', anchor: { startWord, endWord } });
    const overlapping = run({
      broll: [item({ anchor: { startWord: 1, endWord: 4 } }), second(3, 6)],
    });
    expect(overlapping).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'BROLL_OVERLAP',
        path: 'broll[1].anchor',
      }),
    ]);
    expect(overlapping[0]?.message).toContain('b1');
    // word 1..2 ends at 2500; word 3 starts at 3000: gap, not overlap. Use a cut to touch.
    const touching = run({
      broll: [item({ anchor: { startWord: 1, endWord: 2 } }), second(3, 4)],
      cuts: [cut('c1', 2500, 3000)],
    });
    expect(touching).toEqual([]);
  });

  it('reports overlap on the later item even when listed first', () => {
    const issues = run({
      broll: [
        item({ id: 'b2', anchor: { startWord: 3, endWord: 6 } }),
        item({ anchor: { startWord: 1, endWord: 4 } }),
      ],
    });
    expect(issues.map((issue) => issue.path)).toEqual(['broll[0].anchor']);
  });

  it('BROLL_OVERLAPS_VISUAL (error) when a broll window overlaps a visual window', () => {
    const visual = {
      id: 'viz-1',
      template: 'stat-counter',
      anchor: { startWord: 2, endWord: 4 },
      layout: 'full-screen',
      data: { value: 3, unit: 'x', label: 'growth' },
    };
    const issues = run({ broll: [item()], visuals: [visual] });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'BROLL_OVERLAPS_VISUAL',
        path: 'broll[0].anchor',
      }),
    ]);
    expect(issues[0]?.message).toContain('viz-1');
  });

  it.each(['none', 'unavailable'] as const)(
    'BROLL_CUTOUT_NO_PERSON (error) for cutout when masks.person is %s',
    (person) => {
      const issues = run({ broll: [item({ layout: 'cutout' })] }, person);
      expect(issues).toEqual([
        expect.objectContaining({
          severity: 'error',
          code: 'BROLL_CUTOUT_NO_PERSON',
          path: 'broll[0].layout',
        }),
      ]);
      expect(run({ broll: [item({ layout: 'cutout' })] }, 'ready')).toEqual([]);
    },
  );

  it('BROLL_IGNORED_FIELD (warning) at broll[0].position when layout is not overlay', () => {
    const issues = run({ broll: [item({ position: 'upper' })] });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'BROLL_IGNORED_FIELD',
        path: 'broll[0].position',
      }),
    ]);
    expect(run({ broll: [item({ layout: 'overlay', position: 'upper' })] })).toEqual([]);
  });

  it('a window across a cut is one continuous output range', () => {
    // words 4..9 with word 6 cut: output = word4.start .. word9.end, no gap, so not too short
    // and a following item that starts at word 10 (right after) does not overlap it.
    const issues = run({
      broll: [
        item({ anchor: { startWord: 4, endWord: 9 } }),
        item({ id: 'b2', anchor: { startWord: 10, endWord: 12 } }),
      ],
      cuts: [cut('c1', 5800, 6900)],
    });
    expect(issues).toEqual([]);
  });

  it('BROLL_PICTURE_COUNT (error) when a sequence or split-top has the wrong number of pictures', () => {
    expect(run({ broll: [item({ layout: 'sequence' })] })).toEqual([
      expect.objectContaining({ code: 'BROLL_PICTURE_COUNT', path: 'broll[0].extraPaths' }),
    ]);
    expect(run({ broll: [item({ layout: 'sequence', extraPaths: ['/p/b.jpg'] })] })).toEqual([]);
    const five = item({
      layout: 'split-top',
      extraPaths: ['/b.jpg', '/c.jpg', '/d.jpg', '/e.jpg'],
    });
    expect(run({ broll: [five] })[0]).toMatchObject({
      severity: 'error',
      code: 'BROLL_PICTURE_COUNT',
    });
    expect(run({ broll: [item({ layout: 'split-top', extraPaths: ['/b.jpg'] })] })).toEqual([]);
  });

  it('BROLL_PICTURE_COUNT (error) when a collage has 1 or 5 pictures; 2 to 4 pass', () => {
    const one = run({ broll: [item({ layout: 'collage' })] });
    expect(one).toEqual([
      expect.objectContaining({ severity: 'error', code: 'BROLL_PICTURE_COUNT' }),
    ]);
    expect(one[0]?.message).toContain('2–4');
    expect(one[0]?.hint).toContain('grid');
    const four = ['/b.jpg', '/c.jpg', '/d.jpg'];
    expect(run({ broll: [item({ layout: 'collage', extraPaths: four })] })).toEqual([]);
    const five = run({ broll: [item({ layout: 'collage', extraPaths: [...four, '/e.jpg'] })] });
    expect(five).toEqual([
      expect.objectContaining({ severity: 'error', code: 'BROLL_PICTURE_COUNT' }),
    ]);
  });

  it('never warns BROLL_RUN_TOO_SHORT for a collage: its tiles show together', () => {
    // Words 1..2: 1500 ms, under 600 ms for each of four pictures in turn.
    const collage = item({
      layout: 'collage',
      anchor: { startWord: 1, endWord: 2 },
      extraPaths: ['/b.jpg', '/c.jpg', '/d.jpg'],
    });
    expect(run({ broll: [collage] }).map((i) => i.code)).not.toContain('BROLL_RUN_TOO_SHORT');
  });

  it('names collage in the hints for extraPaths and holdMs nothing reads', () => {
    const issues = run({
      broll: [
        item({ extraPaths: ['/p/b.jpg'] }),
        item({ id: 'b2', anchor: { startWord: 5, endWord: 7 }, holdMs: 800 }),
      ],
    });
    expect(issues[0]?.message).toContain('collage');
    expect(issues[0]?.hint).toContain('collage');
    expect(issues[1]?.hint).toContain('collage');
  });

  it('BROLL_RUN_TOO_SHORT (warning) when the window gives a picture under 600 ms', () => {
    // Words 1..3: 2500 ms; four pictures fit at 625 ms each, five do not.
    const four = ['/b.jpg', '/c.jpg', '/d.jpg'];
    expect(run({ broll: [item({ layout: 'sequence', extraPaths: four })] })).toEqual([]);
    const five = run({ broll: [item({ layout: 'sequence', extraPaths: [...four, '/e.jpg'] })] });
    expect(five).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'BROLL_RUN_TOO_SHORT' }),
    ]);
    const held = run({
      broll: [item({ layout: 'sequence', extraPaths: ['/b.jpg'], holdMs: 2000 })],
    });
    expect(held[0]?.message).toContain('only 1 fit');
  });

  it('BROLL_IGNORED_FIELD (warning) for extraPaths or holdMs where nothing reads them', () => {
    const issues = run({
      broll: [
        item({ extraPaths: ['/p/b.jpg'] }),
        item({ id: 'b2', anchor: { startWord: 5, endWord: 7 }, holdMs: 800 }),
      ],
    });
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['BROLL_IGNORED_FIELD', 'broll[0].extraPaths'],
      ['BROLL_IGNORED_FIELD', 'broll[1].holdMs'],
    ]);
  });
});
