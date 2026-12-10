import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { LoudnessTrack } from '../../src/domain/loudness.js';
import { energyFacts, energyPart } from '../../src/domain/virality-energy.js';
import { timedWords } from '../clip-words.js';

const STEP = 50;

/** A track with each word at its dB, quiet (-60 dB) between words, plus loud extra sounds. */
function trackFor(
  words: readonly TranscriptWord[],
  dbOf: (i: number) => number,
  extra: readonly (TimeRange & { db: number })[] = [],
): LoudnessTrack {
  const endMs = Math.max(...words.map((w) => w.range.endMs), ...extra.map((e) => e.endMs)) + 500;
  const db = Array.from({ length: Math.ceil(endMs / STEP) }, () => -60);
  const paint = (range: TimeRange, value: number): void => {
    for (let i = range.startMs / STEP; i < range.endMs / STEP; i++) db[i] = value;
  };
  words.forEach((w, i) => {
    paint(w.range, dbOf(i));
  });
  extra.forEach((e) => {
    paint(e, e.db);
  });
  return { stepMs: STEP, db };
}

const TEXT = 'We test prices every week and buyers tell us what works best for them now.';

function clip(words: TranscriptWord[]) {
  return { words, startMs: 0, endMs: (words.at(-1)?.range.endMs ?? 0) + 200 };
}

describe('energyPart', () => {
  it('is UNKNOWN without a loudness track, never assumed lively', () => {
    const result = energyPart(clip(timedWords(TEXT)));
    expect(result.points).toBeUndefined();
    expect(result.reason).toBe('not scored: no audio loudness for this source');
  });

  it('is UNKNOWN when too few words fall inside the track', () => {
    const words = timedWords('Short one here.');
    const result = energyPart({ ...clip(words), loudness: { stepMs: STEP, db: [-20] } });
    expect(result.points).toBeUndefined();
    expect(result.reason).toContain('too few words');
  });

  it('scores a voice that moves word to word above a flat one', () => {
    const words = timedWords(TEXT);
    const flat = energyPart({ ...clip(words), loudness: trackFor(words, () => -20) });
    const lively = energyPart({
      ...clip(words),
      loudness: trackFor(words, (i) => (i % 3 === 0 ? -12 : -24)),
    });
    expect(lively.points ?? 0).toBeGreaterThan((flat.points ?? 100) + 20);
    expect(flat.reason).toMatch(/^voice flat \(0\.0 dB word to word\)/u);
    expect(lively.reason).toMatch(/^voice lively/u);
  });

  it('marks a quiet opening down and a lifted one up', () => {
    const words = timedWords(TEXT);
    const varied = (i: number) => (i % 2 === 0 ? -18 : -22);
    const quiet = energyPart({
      ...clip(words),
      loudness: trackFor(words, (i) => varied(i) - ((words[i]?.range.startMs ?? 0) < 3000 ? 8 : 0)),
    });
    const lifted = energyPart({
      ...clip(words),
      loudness: trackFor(words, (i) => varied(i) + ((words[i]?.range.startMs ?? 0) < 3000 ? 4 : 0)),
    });
    expect(lifted.points ?? 0).toBeGreaterThan((quiet.points ?? 100) + 15);
    expect(quiet.reason).toMatch(/first 3 s -\d/u);
    expect(lifted.reason).toMatch(/first 3 s \+\d/u);
  });
});

describe('energyFacts', () => {
  it('counts a short loud sound between words as a burst, not a long one', () => {
    const words = [
      ...timedWords('We test prices every week', { startMs: 0 }),
      ...timedWords('and buyers tell us what works', { startMs: 4000, from: 5 }),
      ...timedWords('best for them now', { startMs: 14000, from: 11 }),
    ];
    const track = trackFor(words, () => -20, [
      { startMs: 2500, endMs: 3500, db: -18 },
      { startMs: 7000, endMs: 13000, db: -18 },
    ]);
    expect(energyFacts(track, clip(words))?.bursts).toBe(1);
  });

  it('flags voice-loud sound with no words (a loop leftover) and drops its bursts', () => {
    const words = [
      ...timedWords('So what do we do here', { startMs: 0 }),
      ...timedWords('I am going to show you how', { startMs: 16_000, from: 6 }),
    ];
    const speechNobodyHeard = [4, 6, 8, 10, 12].map((s) => ({
      startMs: s * 1000,
      endMs: s * 1000 + 1500,
      db: -20,
    }));
    const facts = energyFacts(
      trackFor(words, () => -20, speechNobodyHeard),
      clip(words),
    );
    expect(facts?.unworded ?? 0).toBeGreaterThan(0.3);
    const withGaps = energyPart({
      ...clip(words),
      loudness: trackFor(words, () => -20, speechNobodyHeard),
    });
    const clean = energyPart({ ...clip(words), loudness: trackFor(words, () => -20) });
    expect(withGaps.points ?? 100).toBeLessThan((clean.points ?? 0) - 15);
    expect(withGaps.reason).toMatch(/\d+ % of the clip is sound with no words/u);
    expect(withGaps.reason).not.toContain('burst');
  });

  it('measures pace changes over 3 s windows', () => {
    const steady = timedWords(TEXT);
    const uneven = [
      ...timedWords('We test prices every week and buyers', { wordMs: 200, gapMs: 50 }),
      ...timedWords('tell us what works', { startMs: 6000, wordMs: 600, gapMs: 400, from: 7 }),
    ];
    const steadyFacts = energyFacts(
      trackFor(steady, () => -20),
      clip(steady),
    );
    const unevenFacts = energyFacts(
      trackFor(uneven, () => -20),
      clip(uneven),
    );
    expect(unevenFacts?.paceVariation ?? 0).toBeGreaterThan(steadyFacts?.paceVariation ?? 1);
  });
});
