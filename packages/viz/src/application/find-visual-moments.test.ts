import { describe, expect, it } from 'vitest';
import { findVisualMoments, type MomentWord } from './find-visual-moments.js';

/** Splits a sentence the way whisper words come out: punctuation stays on the word. */
function words(sentence: string, firstIndex = 0): MomentWord[] {
  return sentence.split(' ').map((text, k) => ({ i: firstIndex + k, text }));
}

function summary(sentence: string) {
  return findVisualMoments(words(sentence)).map((m) => ({
    kind: m.kind,
    template: m.template,
    text: m.text,
  }));
}

describe('findVisualMoments', () => {
  it('finds a big spoken number and suggests a stat counter', () => {
    const found = findVisualMoments(
      words('Last year our videos got 3.2 million views, which is wild.'),
    );
    expect(found).toEqual([
      expect.objectContaining({
        kind: 'number',
        template: 'stat-counter',
        text: '3.2 million',
        numbers: [3_200_000],
        startWord: 5,
        endWord: 6,
      }),
    ]);
  });

  it('reads numbers written out in words', () => {
    const found = findVisualMoments(words('We hit three point two million downloads this year.'));
    expect(found[0]).toMatchObject({ text: 'three point two million', numbers: [3_200_000] });
  });

  it('turns a percentage into a progress ring', () => {
    expect(summary('About 68% of viewers leave in the first three seconds.')).toEqual([
      { kind: 'percent', template: 'progress-ring', text: '68%' },
    ]);
    expect(summary('Only twenty five percent of people finish a course.')[0]).toMatchObject({
      kind: 'percent',
      text: 'twenty five percent',
    });
  });

  it('spots a numbered list from a count and a list noun', () => {
    expect(summary('Here are three simple steps to grow your channel.')).toEqual([
      { kind: 'steps', template: 'steps-list', text: 'three simple steps' },
    ]);
    expect(summary('I made 5 mistakes when I started.')[0]).toMatchObject({
      kind: 'steps',
      text: '5 mistakes',
    });
  });

  it('spots a list from ordinals in order', () => {
    const found = findVisualMoments(
      words('First, hook them in a second. Second, cut every pause. Third, end on a question.'),
    );
    expect(found[0]).toMatchObject({ kind: 'steps', template: 'steps-list', startWord: 0 });
    expect(found[0]?.text.endsWith('Third,')).toBe(true);
  });

  it('turns years mentioned together into a timeline', () => {
    expect(summary('I started in 2019, went full time in 2021 and launched in 2026.')).toEqual([
      {
        kind: 'years',
        template: 'timeline',
        text: '2019, went full time in 2021 and launched in 2026.',
      },
    ]);
  });

  it('does not treat a lone year as a moment', () => {
    expect(summary('Back in 2019 I had no idea what I was doing.')).toEqual([]);
  });

  it('turns "from X to Y" into a before/after', () => {
    expect(summary('My editing time went from 40 hours to 5 hours a week.')).toEqual([
      { kind: 'change', template: 'before-after', text: 'from 40 hours to 5' },
    ]);
  });

  it('turns compared amounts into comparison bars', () => {
    const found = findVisualMoments(
      words('An agency charges $2,000 a month, a freelancer $600, but our tool is just $29.'),
    );
    expect(found).toEqual([
      expect.objectContaining({
        kind: 'comparison',
        template: 'comparison-bars',
        numbers: [2000, 600, 29],
      }),
    ]);
  });

  it('finds multiples', () => {
    expect(summary('Revenue grew 3x after we changed the hook.')).toEqual([
      { kind: 'multiplier', template: 'stat-counter', text: '3x' },
    ]);
    expect(summary('Our sales doubled in a month.')[0]).toMatchObject({
      kind: 'multiplier',
      text: 'doubled',
    });
  });

  it('turns "from A to B" with places into a route', () => {
    const found = findVisualMoments(words('Last month I moved from Delhi to Dubai for work.'));
    expect(found).toEqual([
      expect.objectContaining({
        kind: 'route',
        template: 'map-highlight',
        text: 'from Delhi to Dubai',
        places: ['Delhi', 'Dubai'],
      }),
    ]);
  });

  it('finds countries, including aliases and multi-word names', () => {
    const found = findVisualMoments(words('We ship to the UK, the United States and India now.'));
    expect(found[0]).toMatchObject({
      kind: 'place',
      places: ['United Kingdom', 'United States of America', 'India'],
    });
  });

  it('ignores lower-case look-alikes such as "tell us"', () => {
    expect(summary('Tell us what you think in the comments.')).toEqual([]);
  });

  it('keeps transcript word indexes and skips fillers', () => {
    const transcript: MomentWord[] = [
      { i: 40, text: 'We' },
      { i: 41, text: 'um', filler: true },
      { i: 42, text: 'made' },
      { i: 43, text: '$10,000' },
      { i: 44, text: 'in' },
      { i: 45, text: 'March.' },
    ];
    expect(findVisualMoments(transcript)).toEqual([
      expect.objectContaining({
        startWord: 43,
        endWord: 43,
        numbers: [10_000],
        reason: 'an amount of money',
      }),
    ]);
  });

  it('returns moments in transcript order without overlaps', () => {
    const found = findVisualMoments(
      words(
        'Three tips. First, 90% of creators quit. Second, we went from Delhi to Dubai in 2024.',
      ),
    );
    const starts = found.map((m) => m.startWord);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    found.forEach((m, k) => {
      const next = found[k + 1];
      if (next !== undefined) expect(m.endWord).toBeLessThan(next.startWord);
    });
  });
});
