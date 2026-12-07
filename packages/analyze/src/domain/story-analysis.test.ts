import { AnalysisSchema, checkPlanAgainstAnalysis, parseEditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { paceScript, type PacedScript } from './script-pace.js';
import { asStoryAnalysis, buildStoryAnalysis, storyMediaInfo } from './story-analysis.js';

const SHA = 'a'.repeat(64);

function paced(script: string): PacedScript {
  const result = paceScript(script);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function media(durationMs: number) {
  return storyMediaInfo({
    path: '/home/me/.work/story-1/why-sleep.mp4',
    sha256: SHA,
    sizeBytes: 123_456,
    durationMs,
    width: 1080,
    height: 1920,
    frameRate: { num: 30, den: 1 },
  });
}

const SCRIPT = 'Sleep is a superpower. Seven hours, every night, changes 3 things.';

describe('storyMediaInfo', () => {
  it('describes a constant-rate, upright SDR clip with an audio track', () => {
    expect(media(4000)).toEqual({
      path: '/home/me/.work/story-1/why-sleep.mp4',
      sha256: SHA,
      sizeBytes: 123_456,
      durationMs: 4000,
      width: 1080,
      height: 1920,
      rotation: 0,
      fps: 30,
      frameRate: { num: 30, den: 1 },
      isVfr: false,
      hasAudio: true,
      colour: { transfer: 'sdr' },
    });
  });

  it('rounds a fractional rate to three decimals like analyze does', () => {
    const ntsc = storyMediaInfo({
      ...media(1000),
      frameRate: { num: 30000, den: 1001 },
    });
    expect(ntsc.fps).toBe(29.97);
  });
});

describe('buildStoryAnalysis', () => {
  const story = paced(SCRIPT);
  const analysis = buildStoryAnalysis({
    id: 'story-0123456789abcdef',
    createdAt: '2026-12-07T10:00:00.000Z',
    media: media(story.durationMs),
    paced: story,
  });

  it('is a valid analysis whose words are the script, timed at the pace', () => {
    expect(AnalysisSchema.safeParse(analysis).success).toBe(true);
    expect(analysis.transcript).toEqual({
      language: 'en',
      model: 'reading-pace-160wpm',
      words: story.words,
    });
    expect(analysis.transcript.words.map((word) => word.text).slice(0, 4)).toEqual([
      'Sleep',
      'is',
      'a',
      'superpower.',
    ]);
  });

  it('has no voice, no cuts, no stills, no person mask and no face track', () => {
    expect(analysis).toMatchObject({
      speech: [],
      suggestedCuts: [],
      stills: [],
      masks: { person: 'none' },
      faces: 'none',
    });
  });

  it('accepts a plain plan with captions without NO_SPEECH or cut warnings', () => {
    const plan = parseEditPlan({
      version: 1,
      source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
      canvases: ['9:16', '16:9'],
      style: { id: 'billboard-fixture' },
      captions: { enabled: true, emphasis: [3], overrides: [] },
    });
    if (!plan.ok) throw new Error(JSON.stringify(plan.error));
    expect(checkPlanAgainstAnalysis(plan.value, analysis)).toEqual([]);
  });

  it('throws when the backdrop is shorter than the words (a bug in the caller)', () => {
    expect(() =>
      buildStoryAnalysis({
        id: 'story-x',
        createdAt: '2026-12-07T10:00:00.000Z',
        media: media(1000),
        paced: story,
      }),
    ).toThrow(/words run to/);
  });
});

describe('asStoryAnalysis', () => {
  it('keeps a voiceover transcript and cuts but drops the person mask and face track', () => {
    const story = paced('Hello there.');
    const spoken = {
      ...buildStoryAnalysis({
        id: 'an-1',
        createdAt: '2026-12-07T10:00:00.000Z',
        media: media(story.durationMs),
        paced: story,
      }),
      masks: { person: 'ready' as const },
      faces: 'ready' as const,
      speech: [{ startMs: 500, endMs: 1200 }],
    };
    const result = asStoryAnalysis(spoken);
    expect(result).toEqual({ ...spoken, masks: { person: 'none' }, faces: 'none' });
  });
});
