import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { directBroll, type DirectorInput } from './broll-director.js';
import { resolveCadence } from './director-cadence.js';
import { mathIdea, openerIdea, sequenceIdea } from './director-layouts.js';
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

describe('sequenceIdea', () => {
  it('runs three pictures on a big count, starting a word early, at most 3 s', () => {
    const words = line(
      'They generated 1.2 million images of bronze masks for the whole film today.',
    );
    const idea = sequenceIdea(words, 'bronze masks');
    expect(idea).toMatchObject({
      template: 'sequence',
      treatment: 'cover',
      broll: { layout: 'sequence', pictures: 3 },
      startWord: 2,
      query: 'bronze masks',
    });
    const end = words.words.find((w) => w.i === idea?.endWord);
    expect((end?.range.endMs ?? 0) - (words.words[2]?.range.startMs ?? 0)).toBeLessThanOrEqual(
      3_000,
    );
  });

  it('is not offered without a count word', () => {
    expect(sequenceIdea(line('They made a lot of images.'), 'images')).toBeUndefined();
  });
});

describe('openerIdea', () => {
  it("puts two pictures of the first line's thing on top, the speaker below", () => {
    const idea = openerIdea(line('A new cinema opened in Beijing this week.'), 'cinema');
    expect(idea).toMatchObject({
      template: 'split-top',
      treatment: 'split',
      broll: { layout: 'split-top', pictures: 2 },
      startWord: 0,
    });
    expect(openerIdea(line('Hello there.'), undefined)).toBeUndefined();
  });
});

describe('the director with the reference layouts', () => {
  it('opens on the speaker on the reel cadence, keeping the opening split as an alternative', () => {
    const r = direct();
    expect(r.beats[0]?.treatment).toBe('speaker');
    expect(ideasOf(r, 'A new cinema').map((i) => i.template)).toContain('split-top');
  });

  it('opens on the split on the dense cadence, without a NOT_OPENING_ON_SPEAKER warning', () => {
    const r = direct({ cadence: resolveCadence('dense') });
    expect(r.beats[0]?.idea?.template).toBe('split-top');
    expect(r.issues.map((i) => i.code)).not.toContain('NOT_OPENING_ON_SPEAKER');
  });

  it('offers a sequence on the big count and a math stage on the sum', () => {
    const r = direct({ cadence: resolveCadence('dense') });
    expect(ideasOf(r, 'They generated').map((i) => i.template)).toContain('sequence');
    expect(ideasOf(r, 'That is').map((i) => i.template)).toContain('math-stage');
  });
});
