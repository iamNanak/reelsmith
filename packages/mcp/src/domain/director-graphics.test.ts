import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { listIdea } from './director-graphics.js';

/** One word every `stepMs`. */
function spoken(text: string, stepMs: number): TranscriptWord[] {
  return text.split(' ').map((word, i) => ({
    i,
    text: word,
    range: { startMs: 1_000 + i * stepMs, endMs: 1_000 + i * stepMs + stepMs - 50 },
    confidence: 0.9,
    filler: false,
  }));
}

const line = (text: string, stepMs: number) => ({
  words: spoken(text, stepMs),
  emphasis: new Set<number>(),
  fix: (t: string) => t,
});

describe('listIdea', () => {
  const LIST = 'Every continuity slip, every light that shifts, every lens that changes.';

  it('covers the speaker when the items come quickly', () => {
    expect(listIdea(line(LIST, 350))).toMatchObject({
      treatment: 'cover',
      layout: 'full-screen',
      data: { items: ['continuity slip', 'light that shifts', 'lens that changes'] },
    });
  });

  it('uses a split when the first item would sit alone on a cover for long', () => {
    const idea = listIdea(line(LIST, 700));
    expect(idea).toMatchObject({ treatment: 'split', layout: 'split', template: 'short-list' });
    expect(idea?.why).toMatch(/spoken far apart/u);
  });

  it('never ends a cut-off item on a preposition', () => {
    const text =
      'Every continuity slip, every light that shifts between cuts, every lens that changes character mid-scene.';
    expect(listIdea(line(text, 300))?.data).toEqual({
      items: ['continuity slip', 'light that shifts', 'lens that changes character'],
    });
  });
});
