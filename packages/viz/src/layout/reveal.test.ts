import { describe, expect, it } from 'vitest';
import { spokenStarts } from './reveal.js';

const heard = (text: string) =>
  text.split(' ').map((word, i) => ({ i, text: word, startMs: 100 * i, endMs: 100 * i + 80 }));

describe('spokenStarts', () => {
  it('times each item by its first word, ignoring case and punctuation', () => {
    const spoken = heard('so first Hook, them then cut the pauses and ask');
    expect(spokenStarts(['Hook fast', 'Cut pauses', '"Ask" a question'], spoken)).toEqual([
      200, 500, 900,
    ]);
  });

  it('matches in order, searching on from the previous match', () => {
    const spoken = heard('cut it then hook then cut again');
    expect(spokenStarts(['Hook fast', 'Cut pauses'], spoken)).toEqual([300, 500]);
  });

  it('leaves an item unheard when its word is not spoken, without losing its place', () => {
    const spoken = heard('hook them and ask');
    expect(spokenStarts(['Hook fast', 'Cut pauses', 'Ask'], spoken)).toEqual([0, undefined, 300]);
    expect(spokenStarts(['Hook', '—'], [])).toEqual([undefined, undefined]);
  });
});
