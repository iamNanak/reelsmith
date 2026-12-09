import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';
import type { EditPlanInput } from './edit-plan.js';

// Fixture words: 0 So, 1 today, 2 um (cut), 3 I, 4 want, 5 to, 6 show, 7 you, 8 something, 9 big.
type Segment = { startWord: number; endWord: number; text: string; show?: boolean };

function seg(startWord: number, endWord: number, text = 't'): Segment {
  return { startWord, endWord, text };
}

function check(
  segments: Segment[],
  extra: Partial<NonNullable<EditPlanInput['captions']>> = {},
  text?: { lang?: string; show?: boolean },
) {
  const captions = {
    ...extra,
    translation: { lang: text?.lang ?? 'en', segments, show: text?.show },
  };
  const issues = checkPlanAgainstAnalysis(parsedPlan({ captions }), parsedAnalysis());
  return issues.filter((issue) => issue.path.startsWith('captions.translation'));
}

describe('translation checks', () => {
  it('accepts segments that cover every kept word', () => {
    expect(check([seg(0, 1), seg(3, 9)])).toEqual([]);
  });

  it('does not care about segment order', () => {
    expect(check([seg(3, 9), seg(0, 1)])).toEqual([]);
  });

  it('reports a segment outside the transcript as WORD_OUT_OF_RANGE (error)', () => {
    expect(check([seg(0, 1), seg(3, 12)])).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'WORD_OUT_OF_RANGE',
        path: 'captions.translation.segments[1]',
        message: expect.stringContaining('12') as unknown,
      }),
    ]);
  });

  it('reports overlapping segments and names both', () => {
    const issues = check([seg(0, 1), seg(3, 5), seg(5, 9)]);

    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'CAPTION_TRANSLATION_OVERLAP',
        path: 'captions.translation.segments[2]',
        message: expect.stringMatching(/segments\[1\].*segments\[2\]/su) as unknown,
      }),
    ]);
  });

  it('treats a duplicate range as an overlap', () => {
    expect(check([seg(3, 9), seg(3, 9), seg(0, 1)]).map((issue) => issue.code)).toEqual([
      'CAPTION_TRANSLATION_OVERLAP',
    ]);
  });

  it('warns when every word of a segment is cut', () => {
    // Word 2 ("um") is the only cut word.
    expect(check([seg(0, 1), seg(2, 2), seg(3, 9)])).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_CUT',
        path: 'captions.translation.segments[1]',
      }),
    ]);
  });

  it('warns when only some words of a segment are cut', () => {
    expect(check([seg(0, 9)])).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_PARTLY_CUT',
        path: 'captions.translation.segments[0]',
        message: expect.stringContaining('may still mention words that are cut') as unknown,
      }),
    ]);
  });

  it('lists kept words with no segment, and ignores cut words', () => {
    const issues = check([seg(0, 1), seg(5, 6)]);

    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_GAPS',
        path: 'captions.translation',
        message: expect.stringContaining('3–4, 7–9') as unknown,
      }),
    ]);
  });

  it('warns when a boundary falls inside a replace span and says where it moves', () => {
    const issues = check([seg(0, 1), seg(3, 6), seg(7, 9)], {
      replace: [{ from: 'show you', to: 'show ya' }],
    });

    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_SPLITS_SPAN',
        message: expect.stringContaining('end of the span') as unknown,
      }),
    ]);
  });

  it('does not warn when boundaries sit between replace spans', () => {
    expect(
      check([seg(0, 1), seg(3, 5), seg(6, 9)], { replace: [{ from: 'show you', to: 'x' }] }),
    ).toEqual([]);
  });

  it.each([
    ['Arabic', 'مرحبا'],
    ['Hebrew', 'שלום'],
  ])('rejects %s text as an error', (_name, text) => {
    expect(check([seg(0, 1, text), seg(3, 9)], {}, { lang: 'ar' })).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'CAPTION_TRANSLATION_RTL_UNSUPPORTED',
        path: 'captions.translation.segments[0].text',
      }),
    ]);
  });

  it('still runs every check when show is false', () => {
    expect(
      check([seg(0, 1), seg(3, 5), seg(5, 9)], {}, { show: false }).map((i) => i.code),
    ).toEqual(['CAPTION_TRANSLATION_OVERLAP']);
  });

  it('reports nothing when there is no translation', () => {
    expect(checkPlanAgainstAnalysis(parsedPlan({}), parsedAnalysis())).toEqual([]);
  });
});
