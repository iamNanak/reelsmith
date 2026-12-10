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
import { findBestTakes } from './best-takes.js';
import { suggestCuts, tightTakeCuts } from './suggest-cuts.js';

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

  it('cuts the earlier take of a retake, padded to the words around it', () => {
    const retake = words([
      ['So', 0, 300],
      ['today', 350, 700],
      ['I', 900, 1000],
      ['want', 1050, 1300],
      ['to', 1350, 1450],
      ['show,', 1500, 1800],
      ['I', 2300, 2400],
      ['want', 2450, 2700],
      ['to', 2750, 2850],
      ['show', 2900, 3200],
      ['you', 3250, 3500],
    ]);
    expect(cutsFor(retake, 4000)).toEqual([
      { id: 'cut-1', range: { startMs: 850, endMs: 2150 }, reason: 'retake' },
      { id: 'cut-2', range: { startMs: 3650, endMs: 4000 }, reason: 'dead-air' },
    ]);
  });

  it('sees a retake through a filler between the takes and cuts both as one', () => {
    const retake = words([
      ['Hi', 0, 300],
      ['I', 500, 600],
      ['want', 650, 900],
      ['um', 1100, 1300, true],
      ['I', 1500, 1600],
      ['want', 1650, 1900],
      ['it', 1950, 2200],
    ]);
    expect(cutsFor(retake, 2500)).toEqual([
      { id: 'cut-1', range: { startMs: 450, endMs: 1350 }, reason: 'retake' },
    ]);
  });

  it('finds Hinglish and Devanagari retakes and leaves stutters alone', () => {
    const hinglish = words([
      ['Aaj', 0, 300],
      ['hum,', 350, 600],
      ['aaj', 1000, 1300],
      ['hum', 1350, 1600],
      ['baat', 1650, 1900],
      ['karenge', 1950, 2400],
    ]);
    const hindi = words([
      ['मैं', 0, 300],
      ['कहना,', 350, 700],
      ['मैं', 1100, 1400],
      ['कहना', 1450, 1800],
      ['चाहता', 1850, 2200],
      ['हूँ।', 2250, 2500],
    ]);
    const stutter = words([
      ['no', 0, 200],
      ['no', 250, 450],
      ['no', 500, 700],
      ['way', 750, 2400],
    ]);
    expect(cutsFor(hinglish, 2400).map((cut) => cut.reason)).toEqual(['retake']);
    expect(cutsFor(hindi, 2500).map((cut) => cut.reason)).toEqual(['retake']);
    expect(cutsFor(stutter, 2400)).toEqual([]);
  });

  it('cuts the weaker take of a sentence said again later, not only right away', () => {
    const takes = words([
      ['Three', 0, 300],
      ['um', 400, 600, true],
      ['tricks', 700, 1000],
      ['for', 1050, 1200],
      ['sleep.', 1250, 1600],
      ['Here', 1900, 2000],
      ['we', 2050, 2100],
      ['go.', 2150, 2400],
      ['Three', 2500, 2800],
      ['tricks', 2850, 3100],
      ['for', 3150, 3300],
      ['sleep.', 3350, 3700],
    ]);
    expect(cutsFor(takes, 3700)).toEqual([
      { id: 'cut-1', range: { startMs: 0, endMs: 1750 }, reason: 'retake' },
    ]);
  });

  it('pads no cut onto a take whisper butts against the next word; the voice pass cuts it midway', () => {
    const takes = words([
      ['Three', 0, 300],
      ['tricks', 350, 700],
      ['for', 750, 900],
      ['sleep.', 950, 1500],
      ['Here', 1510, 1700],
      ['we', 1750, 1900],
      ['go.', 1950, 2200],
      ['Three', 2500, 2800],
      ['tricks', 2850, 3100],
      ['for', 3150, 3300],
      ['sleep,', 3350, 3700],
      ['now.', 3750, 4000],
    ]);
    expect(cutsFor(takes, 4000)).toEqual([]);
    expect(tightTakeCuts(takes, findBestTakes(takes))).toEqual([
      { range: { startMs: 0, endMs: 1505 }, reason: 'retake' },
    ]);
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

/** With a vocabulary, words repeat often enough to make retakes. */
function randomClip(seed: number, vocabulary?: readonly string[]) {
  const next = random(seed);
  const specs: Spec[] = [];
  let at = Math.round(next() * 1500);
  const count = 5 + Math.floor(next() * 60);
  for (let k = 0; k < count; k++) {
    const length = 40 + Math.round(next() * 500);
    const text =
      vocabulary === undefined
        ? `w${String(k)}`
        : (vocabulary[Math.floor(next() * vocabulary.length)] ?? '');
    specs.push([text, at, at + length, next() < 0.15]);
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

const SEEDS = Array.from({ length: 300 }, (_, k) => k + 1);
const VOCABULARY = ['ek', 'do', 'तीन'];

interface PropertyCase {
  readonly seed: number;
  readonly vocabulary?: readonly string[];
}

const CASES: PropertyCase[] = SEEDS.flatMap((seed) => [{ seed }, { seed, vocabulary: VOCABULARY }]);

describe('suggestCuts property: a plan of the suggested cuts passes the schema checks', () => {
  it.each(CASES)('seed $seed $vocabulary', ({ seed, vocabulary }: PropertyCase) => {
    const analysis = analysisFor(randomClip(seed, vocabulary));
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

  it('inputs exercise every kind of cut (the property is not vacuous)', () => {
    const cuts = Array.from({ length: 300 }, (_, k) => analysisFor(randomClip(k + 1))).flatMap(
      (analysis) => analysis.suggestedCuts,
    );
    expect(cuts.filter((cut) => cut.reason === 'filler').length).toBeGreaterThan(100);
    expect(cuts.filter((cut) => cut.reason === 'dead-air').length).toBeGreaterThan(100);
    const repeating = SEEDS.flatMap(
      (seed) => analysisFor(randomClip(seed, VOCABULARY)).suggestedCuts,
    );
    expect(repeating.filter((cut) => cut.reason === 'retake').length).toBeGreaterThan(100);
  });
});
