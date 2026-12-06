import {
  AnalysisSchema,
  checkPlanAgainstAnalysis,
  EditPlanSchema,
  type Cut,
  type TimeRange,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { findDeadAir } from './gaps.js';
import { suggestCuts } from './suggest-cuts.js';

type Spec = [string, number, number, boolean?];

function words(specs: Spec[]): TranscriptWord[] {
  return specs.map(([text, startMs, endMs, filler], i) => ({
    i,
    text,
    range: { startMs, endMs },
    confidence: 0.9,
    filler: filler ?? false,
  }));
}

/** The schema fixture's clip: one "um" and a 2.2 s silence. */
const sample = words([
  ['So', 500, 700],
  ['today', 750, 1100],
  ['um', 1300, 1500, true],
  ['I', 1700, 1800],
  ['want', 1850, 2100],
  ['to', 2150, 2250],
  ['show', 2300, 2600],
  ['you', 2650, 2800],
  ['something', 5000, 5600],
  ['big', 5700, 6100],
]);

function cutsFor(list: TranscriptWord[], durationMs: number, speech: TimeRange[] = []): Cut[] {
  const deadAir = findDeadAir({ words: list, speech, durationMs });
  return suggestCuts({ words: list, deadAir, durationMs });
}

describe('suggestCuts', () => {
  it('cuts the filler and the silences with 150 ms of padding', () => {
    expect(cutsFor(sample, 8000)).toEqual([
      { id: 'cut-1', range: { startMs: 0, endMs: 350 }, reason: 'dead-air' },
      { id: 'cut-2', range: { startMs: 1250, endMs: 1550 }, reason: 'filler' },
      { id: 'cut-3', range: { startMs: 2950, endMs: 4850 }, reason: 'dead-air' },
      { id: 'cut-4', range: { startMs: 6250, endMs: 8000 }, reason: 'dead-air' },
    ]);
  });

  it('skips a filler too close to its neighbours to cut cleanly', () => {
    const tight = words([
      ['I', 0, 500],
      ['um', 560, 700, true],
      ['know', 760, 1200],
    ]);
    expect(cutsFor(tight, 1200).filter((cut) => cut.reason === 'filler')).toEqual([]);
  });

  it('cuts a run of fillers as one and merges it with touching dead air', () => {
    const run = words([
      ['So', 0, 400],
      ['um', 1000, 1200, true],
      ['uh', 1250, 1400, true],
      ['yes', 3000, 3400],
    ]);
    expect(cutsFor(run, 3400)).toEqual([
      { id: 'cut-1', range: { startMs: 550, endMs: 2850 }, reason: 'filler' },
    ]);
  });

  it('suggests nothing for a clip with no words (silence or music only)', () => {
    expect(cutsFor([], 10_000)).toEqual([]);
    expect(cutsFor(words([['um', 100, 300, true]]), 10_000)).toEqual([]);
  });

  it('suggests nothing for clips under 2 s', () => {
    expect(cutsFor(words([['Hi', 100, 300]]), 1900)).toEqual([]);
  });

  it('drops dead-air cuts that would be shorter than 200 ms after padding', () => {
    const short = words([
      ['a', 0, 1000],
      ['b', 1450, 2000],
      ['c', 2490, 3000],
    ]);
    expect(cutsFor(short, 3000)).toEqual([]);
  });
});

/** Seeded pseudo-random numbers so failures can be replayed. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function randomClip(seed: number) {
  const next = random(seed);
  const specs: Spec[] = [];
  let at = Math.round(next() * 1500);
  const count = 5 + Math.floor(next() * 60);
  for (let k = 0; k < count; k++) {
    const length = 40 + Math.round(next() * 500);
    specs.push([`w${String(k)}`, at, at + length, next() < 0.15]);
    at += length + Math.round(next() < 0.2 ? next() * 3000 : next() * 300);
  }
  const durationMs = at + Math.round(next() * 2000) + 1;
  const list = words(specs);
  const speech = list
    .filter(() => next() < 0.7)
    .map((word) => ({
      startMs: Math.max(0, word.range.startMs - 30),
      endMs: Math.min(durationMs, word.range.endMs + 250),
    }));
  return { list, durationMs, speech };
}

function analysisFor({ list, durationMs, speech }: ReturnType<typeof randomClip>) {
  return AnalysisSchema.parse({
    version: 1,
    id: 'an-prop',
    createdAt: '2026-12-07T10:00:00Z',
    media: {
      path: '/clips/prop.mov',
      sha256: 'a'.repeat(64),
      sizeBytes: 1,
      durationMs,
      width: 1080,
      height: 1920,
      rotation: 0,
      fps: 30,
      isVfr: false,
      hasAudio: true,
      colour: { transfer: 'sdr' },
    },
    transcript: { language: 'en', model: 'test', words: list },
    speech: [],
    suggestedCuts: suggestCuts({
      words: list,
      deadAir: findDeadAir({ words: list, speech, durationMs }),
      durationMs,
    }),
    stills: [],
    masks: { person: 'none' },
  });
}

describe('suggestCuts property: a plan of the suggested cuts passes the schema checks', () => {
  it.each(Array.from({ length: 300 }, (_, k) => k + 1))('seed %i', (seed) => {
    const analysis = analysisFor(randomClip(seed));
    const plan = EditPlanSchema.parse({
      version: 1,
      source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
      canvases: ['9:16'],
      cuts: analysis.suggestedCuts,
      style: { id: 'billboard', slots: {} },
    });
    const issues = checkPlanAgainstAnalysis(plan, analysis).filter((issue) =>
      ['CUT_SPLITS_WORD', 'CUT_TOO_TIGHT', 'OUT_OF_RANGE', 'EMPTY_OUTPUT'].includes(issue.code),
    );
    expect(issues).toEqual([]);
  });

  it('inputs exercise both kinds of cut (the property is not vacuous)', () => {
    const cuts = Array.from({ length: 300 }, (_, k) => analysisFor(randomClip(k + 1))).flatMap(
      (analysis) => analysis.suggestedCuts,
    );
    expect(cuts.filter((cut) => cut.reason === 'filler').length).toBeGreaterThan(100);
    expect(cuts.filter((cut) => cut.reason === 'dead-air').length).toBeGreaterThan(100);
  });
});
