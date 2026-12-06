import { describe, expect, it } from 'vitest';
import { analysisInput, parsedAnalysis, parsedPlan, planInput } from '../../test/fixtures.js';
import type { Analysis } from './analysis.js';
import type { EditPlanInput } from './edit-plan.js';
import { checkCaptionWords } from './analysis-check-captions.js';
import { mergeCutRanges } from './cut-spans.js';

function check(
  captions: EditPlanInput['captions'],
  analysis: Analysis = parsedAnalysis(),
  cuts: EditPlanInput['cuts'] = planInput.cuts,
) {
  const plan = parsedPlan({ captions, cuts });
  return checkCaptionWords({
    captions: plan.captions,
    spans: mergeCutRanges(
      plan.cuts.map((cut) => cut.range),
      analysis.media.durationMs,
    ),
    media: analysis.media,
    words: analysis.transcript.words,
  });
}

const silent = parsedAnalysis({ transcript: { ...analysisInput.transcript, words: [] } });
const noAudio = parsedAnalysis({
  media: { ...analysisInput.media, hasAudio: false },
  transcript: { ...analysisInput.transcript, words: [] },
});

describe('checkCaptionWords: WORD_OUT_OF_RANGE', () => {
  it('accepts emphasis and overrides on the last word', () => {
    expect(check({ emphasis: [9], overrides: [{ word: 9, text: 'BIG' }] })).toEqual([]);
  });

  it('flags an emphasis index past the last word', () => {
    expect(check({ emphasis: [3, 10] })).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'WORD_OUT_OF_RANGE',
        path: 'captions.emphasis[1]',
      }),
    ]);
  });

  it('flags an override word past the last word', () => {
    expect(check({ overrides: [{ word: 12, text: 'x' }] })).toEqual([
      expect.objectContaining({ code: 'WORD_OUT_OF_RANGE', path: 'captions.overrides[0].word' }),
    ]);
  });

  it('flags every index when the transcript has no words', () => {
    const issues = check({ enabled: false, emphasis: [0] }, silent);
    expect(issues.map((issue) => issue.code)).toEqual(['WORD_OUT_OF_RANGE']);
  });
});

describe('checkCaptionWords: WORD_CUT', () => {
  it('warns when an emphasised word is removed by a cut', () => {
    // Word 2 ("um", 1300–1500) is inside the fixture cut 1250–1550.
    expect(check({ emphasis: [2] })).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'WORD_CUT',
        path: 'captions.emphasis[0]',
      }),
    ]);
  });

  it('warns when touching cuts together remove an emphasised word', () => {
    const cuts = [
      { id: 'a', range: { startMs: 1250, endMs: 1400 }, reason: 'filler' as const },
      { id: 'b', range: { startMs: 1400, endMs: 1550 }, reason: 'filler' as const },
    ];
    expect(check({ emphasis: [2] }, parsedAnalysis(), cuts).map((issue) => issue.code)).toEqual([
      'WORD_CUT',
    ]);
  });

  it('warns when an overridden word is removed by a cut', () => {
    expect(check({ overrides: [{ word: 2, text: 'uh' }] })).toEqual([
      expect.objectContaining({ code: 'WORD_CUT', path: 'captions.overrides[0].word' }),
    ]);
  });
});

describe('checkCaptionWords: NO_SPEECH', () => {
  it('warns when captions are on but the transcript is empty', () => {
    expect(check({}, silent)).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'NO_SPEECH', path: 'captions' }),
    ]);
  });

  it('warns when captions are on but the clip has no audio', () => {
    expect(check({}, noAudio).map((issue) => issue.code)).toEqual(['NO_SPEECH']);
  });

  it('accepts captions turned off on a silent clip', () => {
    expect(check({ enabled: false }, silent)).toEqual([]);
  });
});
