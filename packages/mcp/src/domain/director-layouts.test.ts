import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { directBroll, type DirectorInput } from './broll-director.js';
import { resolveCadence } from './director-cadence.js';
import { gridIdea, mathIdea, sandwichIdea } from './director-layouts.js';
import { BROLL_ROUTES } from './director-types.js';

/** One word every 400 ms, with a 600 ms pause after each sentence. */
function spoken(text: string): TranscriptWord[] {
  let at = 0;
  return text.split(' ').map((word, i) => {
    const range = { startMs: at, endMs: at + 350 };
    at += /[.!?]$/u.test(word) ? 1_000 : 400;
    return { i, text: word, range, confidence: 0.9, filler: false };
  });
}

const line = (text: string) => ({
  words: spoken(text),
  emphasis: new Set<number>(),
  fix: (t: string) => t,
});

const SCRIPT = spoken(
  [
    'A new cinema opened in Beijing this week.',
    'Its first film was made by machines, not people.',
    'They generated 1.2 million images of ancient bronze masks for it.',
    'That is 1200000 images divided by 6000 seconds of film.',
    'The studio says the cost fell sharply this year.',
    'Nobody in the audience could tell the difference at all.',
    'Follow for the next part of this story.',
  ].join(' '),
);

function direct(overrides: Partial<DirectorInput> = {}) {
  return directBroll({
    words: SCRIPT,
    durationMs: (SCRIPT.at(-1)?.range.endMs ?? 0) + 500,
    moments: [],
    emphasis: new Set(),
    replace: [],
    cadence: resolveCadence('reel'),
    routes: new Set(BROLL_ROUTES.filter((r) => r !== 'generate')),
    ...overrides,
  });
}

const ideasOf = (r: ReturnType<typeof direct>, start: string) => {
  const found = r.beats.find((b) => b.text.startsWith(start));
  return [found?.idea, ...(found?.alternatives ?? [])].filter((x) => x !== undefined);
};

describe('mathIdea', () => {
  it('stages a sum worked out aloud: two numbers and a sum word', () => {
    const idea = mathIdea(line('That is 1200000 images divided by 6000 seconds.'));
    expect(idea).toMatchObject({
      template: 'math-stage',
      treatment: 'cover',
      layout: 'full-screen',
    });
    expect(idea?.needs).toMatch(/2–4 lines, the result last/u);
    expect(idea?.timing).toMatchObject({ kind: 'sync', word: 4 });
  });

  it('needs both: one number with a sum word, or two numbers without one, is not a sum', () => {
    expect(mathIdea(line('That is 200 images per second.'))).toBeUndefined();
    expect(mathIdea(line('We had 20 people and 3 cameras.'))).toBeUndefined();
  });
});

describe('gridIdea', () => {
  it('bursts a montage grid on a big count, starting a word early, at most 2.8 s', () => {
    const words = line(
      'They generated 1.2 million images of bronze masks for the whole film today.',
    );
    const idea = gridIdea(words, 'bronze masks');
    expect(idea).toMatchObject({
      template: 'grid',
      treatment: 'cover',
      broll: { layout: 'grid', pictures: 4 },
      startWord: 2,
      query: 'bronze masks',
    });
    const end = words.words.find((w) => w.i === idea?.endWord);
    expect((end?.range.endMs ?? 0) - (words.words[2]?.range.startMs ?? 0)).toBeLessThanOrEqual(
      2_800,
    );
  });

  it('is not offered without a count word', () => {
    expect(gridIdea(line('They made a lot of images.'), 'images')).toBeUndefined();
  });
});

describe('sandwichIdea', () => {
  it('frames the opening line with two pictures of its thing, the speaker in view', () => {
    const idea = sandwichIdea(line('A new cinema opened in Beijing this week.'), 'cinema');
    expect(idea).toMatchObject({
      template: 'sandwich',
      treatment: 'split',
      broll: { layout: 'sandwich', pictures: 2 },
      startWord: 0,
    });
    expect(sandwichIdea(line('Hello there.'), undefined)).toBeUndefined();
  });
});

describe('the director with the reference layouts', () => {
  it('opens on the speaker on the reel cadence, keeping the sandwich as an alternative', () => {
    const r = direct();
    expect(r.beats[0]?.treatment).toBe('speaker');
    expect(ideasOf(r, 'A new cinema').map((i) => i.template)).toContain('sandwich');
  });

  it('opens on the sandwich on the dense cadence, without a NOT_OPENING_ON_SPEAKER warning', () => {
    const r = direct({ cadence: resolveCadence('dense') });
    expect(r.beats[0]?.idea?.template).toBe('sandwich');
    expect(r.issues.map((i) => i.code)).not.toContain('NOT_OPENING_ON_SPEAKER');
  });

  it('offers a grid on the big count and a math stage on the sum', () => {
    const r = direct({ cadence: resolveCadence('dense') });
    expect(ideasOf(r, 'They generated').map((i) => i.template)).toContain('grid');
    expect(ideasOf(r, 'That is').map((i) => i.template)).toContain('math-stage');
  });
});
