import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { openingIssues } from './opening-issues.js';
import { pacingIssues } from './pacing-issues.js';

/** Words 500 ms apart and 400 ms long: 40 words make a 20 s reel. */
const words = (count: number): TranscriptWord[] =>
  Array.from({ length: count }, (_, i) => ({
    i,
    text: `w${String(i)}`,
    range: { startMs: i * 500, endMs: i * 500 + 400 },
    confidence: 0.98,
    filler: false,
  }));

const analysis = (count = 40): Analysis =>
  ({
    media: { durationMs: count * 500 },
    transcript: { words: words(count) },
  }) as unknown as Analysis;

function plan(over: Record<string, unknown> = {}, slots: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const cue = (startWord: number) => [{ id: 'c', anchor: { startWord, endWord: startWord } }];
const codes = (p: EditPlan, a: Analysis = analysis()) =>
  openingIssues({ plan: p, analysis: a }).map((issue) => issue.code);

describe('openingIssues', () => {
  it('NO_HOOK when nothing but speech happens in the first second', () => {
    const p = plan({}, { featured: cue(3) });
    const [found] = openingIssues({ plan: p, analysis: analysis() });
    expect(found?.code).toBe('NO_HOOK');
    expect(found?.severity).toBe('warning');
    expect(found?.path).toBe('style.slots.hook');
    expect(found?.message).toContain('first second');
  });

  it('silent when a hook card is set', () => {
    expect(codes(plan({}, { hook: { text: 'Foldable' }, featured: cue(3) }))).toEqual([]);
  });

  it('silent when a visual or featured cue starts by 1000 ms', () => {
    expect(codes(plan({}, { featured: cue(2) }))).toEqual([]);
    const visual = {
      visuals: [
        {
          id: 'v',
          template: 'counter',
          anchor: { startWord: 1, endWord: 4 },
          layout: 'full-screen',
          data: { to: 100 },
        },
      ],
    };
    expect(codes(plan(visual, { featured: cue(3) }))).toEqual([]);
  });

  it('silent when a B-roll item, camera move or grade range starts by 1000 ms', () => {
    const broll = [
      { id: 'b', path: '/p/a.jpg', anchor: { startWord: 1, endWord: 3 }, layout: 'full' },
    ];
    expect(codes(plan({ broll }, { featured: cue(3) }))).toEqual([]);
    const move = {
      id: 'm',
      kind: 'zoom',
      range: { startMs: 600, endMs: 2000 },
      target: 'face',
      scale: 1.15,
    };
    expect(codes(plan({ camera: { moves: [move] } }, { featured: cue(3) }))).toEqual([]);
    const ranges = [{ anchor: { startWord: 2, endWord: 4 }, lutId: 'warm', strength: 0.5 }];
    const grade = { lutId: 'neutral', strength: 0, ranges };
    expect(codes(plan({ grade }, { featured: cue(3) }))).toEqual([]);
  });

  it('silent when HOOK_STILL already fires', () => {
    const p = plan({}, { featured: cue(6) });
    expect(codes(p)).toEqual([]);
    expect(pacingIssues({ plan: p, analysis: analysis() }).map((i) => i.code)).toContain(
      'HOOK_STILL',
    );
  });

  it('a jump cut alone is not a hook', () => {
    const cuts = [{ id: 'k', range: { startMs: 600, endMs: 900 }, reason: 'manual' }];
    expect(codes(plan({ cuts }, { featured: cue(3) }))).toEqual(['NO_HOOK']);
  });

  it('reel shorter than 5 s: silent', () => {
    expect(codes(plan({}, { featured: cue(3) }), analysis(8))).toEqual([]);
  });
});
