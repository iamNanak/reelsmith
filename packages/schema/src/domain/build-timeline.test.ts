import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { buildTimeline, resolveAnchor, toOutputMs } from './build-timeline.js';
import type { Cut } from './cut.js';
import type { EditPlanInput } from './edit-plan.js';

function cut(startMs: number, endMs: number): Cut {
  return { id: `c-${String(startMs)}`, range: { startMs, endMs }, reason: 'manual' };
}

function timelineWithCuts(cuts: Cut[]) {
  return buildTimeline(parsedPlan({ cuts }), parsedAnalysis());
}

function wordAt(index: number) {
  return buildTimeline(parsedPlan(), parsedAnalysis()).words.find((w) => w.i === index);
}

describe('buildTimeline segments', () => {
  it('keeps the gaps between the fixture cuts', () => {
    const timeline = buildTimeline(parsedPlan(), parsedAnalysis());
    expect(timeline.segments).toEqual([
      { sourceStartMs: 0, sourceEndMs: 1250, outputStartMs: 0 },
      { sourceStartMs: 1550, sourceEndMs: 2950, outputStartMs: 1250 },
      { sourceStartMs: 4850, sourceEndMs: 8000, outputStartMs: 2650 },
    ]);
    expect(timeline.durationMs).toBe(5800);
  });

  it('is the identity with no cuts', () => {
    const timeline = timelineWithCuts([]);
    expect(timeline.segments).toEqual([{ sourceStartMs: 0, sourceEndMs: 8000, outputStartMs: 0 }]);
    expect(timeline.durationMs).toBe(8000);
    expect(timeline.words).toHaveLength(10);
  });

  it('clamps a cut that runs past the clip end', () => {
    const timeline = timelineWithCuts([cut(7000, 9000)]);
    expect(timeline.segments).toEqual([{ sourceStartMs: 0, sourceEndMs: 7000, outputStartMs: 0 }]);
    expect(timeline.durationMs).toBe(7000);
  });

  it('ignores a cut entirely past the clip end', () => {
    expect(timelineWithCuts([cut(9000, 9500)]).durationMs).toBe(8000);
  });

  it('merges overlapping, touching and unsorted cuts', () => {
    const timeline = timelineWithCuts([
      cut(5000, 6000),
      cut(1000, 2000),
      cut(1500, 3000),
      cut(3000, 4000),
    ]);
    expect(timeline.segments).toEqual([
      { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
      { sourceStartMs: 4000, sourceEndMs: 5000, outputStartMs: 1000 },
      { sourceStartMs: 6000, sourceEndMs: 8000, outputStartMs: 2000 },
    ]);
    expect(timeline.durationMs).toBe(4000);
  });

  it('handles a cut from 0 and a cut to the end', () => {
    const timeline = timelineWithCuts([cut(0, 400), cut(7000, 8000)]);
    expect(timeline.segments).toEqual([
      { sourceStartMs: 400, sourceEndMs: 7000, outputStartMs: 0 },
    ]);
    expect(timeline.durationMs).toBe(6600);
  });

  it('is empty when everything is cut', () => {
    const timeline = timelineWithCuts([cut(0, 8000)]);
    expect(timeline).toEqual({ durationMs: 0, segments: [], words: [] });
  });
});

describe('buildTimeline words', () => {
  it('maps kept words to output time', () => {
    expect(wordAt(3)?.output).toEqual({ startMs: 1400, endMs: 1500 });
    expect(wordAt(8)?.output).toEqual({ startMs: 2800, endMs: 3400 });
    expect(wordAt(8)?.source).toEqual({ startMs: 5000, endMs: 5600 });
  });

  it('drops the fully cut filler', () => {
    expect(wordAt(2)).toBeUndefined();
    expect(buildTimeline(parsedPlan(), parsedAnalysis()).words).toHaveLength(9);
  });

  it('drops a partially cut word', () => {
    const words = timelineWithCuts([cut(1000, 1200)]).words.map((w) => w.i);
    expect(words).not.toContain(1);
    expect(words).toContain(0);
  });

  it('applies caption override text and emphasis', () => {
    const plan = parsedPlan({
      captions: { emphasis: [9], overrides: [{ word: 8, text: 'SOMETHING' }] },
    });
    const timeline = buildTimeline(plan, parsedAnalysis());
    const byIndex = new Map(timeline.words.map((w) => [w.i, w]));
    expect(byIndex.get(8)?.text).toBe('SOMETHING');
    expect(byIndex.get(9)?.emphasis).toBe(true);
    expect(byIndex.get(8)?.emphasis).toBe(false);
    expect(byIndex.get(0)?.text).toBe('So');
  });
});

describe('buildTimeline caption dictionary', () => {
  function timelineWith(captions: EditPlanInput['captions']) {
    return buildTimeline(parsedPlan({ captions }), parsedAnalysis());
  }

  it('shows the replacement on the first word and joins the rest to it', () => {
    const timeline = timelineWith({
      emphasis: [7],
      replace: [{ from: 'show you', to: 'Show-you' }],
    });
    const byIndex = new Map(timeline.words.map((w) => [w.i, w]));
    expect(byIndex.get(6)).toMatchObject({ text: 'Show-you', emphasis: true });
    expect(byIndex.get(6)?.joinedTo).toBeUndefined();
    expect(byIndex.get(7)).toMatchObject({ text: 'you', joinedTo: 6 });
    expect(byIndex.get(7)?.output).toEqual({ startMs: 2350, endMs: 2500 });
    expect(timeline.words).toHaveLength(9);
  });

  it('does not match across a cut word', () => {
    const timeline = timelineWith({ replace: [{ from: 'today um I', to: 'today I' }] });
    expect(timeline.words.map((w) => w.text)).toEqual(
      buildTimeline(parsedPlan(), parsedAnalysis()).words.map((w) => w.text),
    );
  });

  it('lets a per-word override on any word of the span win', () => {
    const timeline = timelineWith({
      overrides: [{ word: 9, text: 'BIG' }],
      replace: [{ from: 'something big', to: 'a surprise' }],
    });
    expect(timeline.words.slice(-2).map((w) => [w.text, w.joinedTo])).toEqual([
      ['something', undefined],
      ['BIG', undefined],
    ]);
  });

  it('leaves the timeline unchanged without rules (old plans)', () => {
    const plain = buildTimeline(parsedPlan(), parsedAnalysis());
    expect(plain.words.every((w) => !('joinedTo' in w))).toBe(true);
  });
});

describe('toOutputMs', () => {
  const timeline = buildTimeline(parsedPlan(), parsedAnalysis());

  it('maps kept source times', () => {
    expect(toOutputMs(timeline, 0)).toBe(0);
    expect(toOutputMs(timeline, 1700)).toBe(1400);
    expect(toOutputMs(timeline, 5000)).toBe(2800);
  });

  it('returns undefined inside a cut', () => {
    expect(toOutputMs(timeline, 1400)).toBeUndefined();
    expect(toOutputMs(timeline, 3000)).toBeUndefined();
  });

  it('treats a segment end as part of that segment', () => {
    expect(toOutputMs(timeline, 1250)).toBe(1250);
    expect(toOutputMs(timeline, 2950)).toBe(2650);
    expect(toOutputMs(timeline, 8000)).toBe(5800);
  });

  it('returns undefined out of range', () => {
    expect(toOutputMs(timeline, 8001)).toBeUndefined();
    expect(toOutputMs(timeline, -1)).toBeUndefined();
  });
});

describe('resolveAnchor', () => {
  const timeline = buildTimeline(parsedPlan(), parsedAnalysis());

  it('covers a single word', () => {
    expect(resolveAnchor(timeline, { startWord: 9, endWord: 9 })).toEqual({
      startMs: 3500,
      endMs: 3900,
    });
  });

  it('spans a cut from the first kept word start to the last kept word end', () => {
    expect(resolveAnchor(timeline, { startWord: 1, endWord: 8 })).toEqual({
      startMs: 750,
      endMs: 3400,
    });
  });

  it('skips cut words at the edges of the anchor', () => {
    expect(resolveAnchor(timeline, { startWord: 2, endWord: 3 })).toEqual({
      startMs: 1400,
      endMs: 1500,
    });
  });

  it('returns undefined when every anchored word is cut', () => {
    expect(resolveAnchor(timeline, { startWord: 2, endWord: 2 })).toBeUndefined();
  });

  it('returns undefined beyond the word count', () => {
    expect(resolveAnchor(timeline, { startWord: 10, endWord: 12 })).toBeUndefined();
  });
});
