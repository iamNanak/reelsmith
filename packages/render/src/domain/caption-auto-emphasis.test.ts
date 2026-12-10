import { describe, expect, it } from 'vitest';
import { pickEmphasis, withPicks } from './caption-auto-emphasis.js';
import type { CaptionUnit } from './caption-units.js';

let next = 0;
function page(line: string, emphasised: readonly string[] = []): CaptionUnit[] {
  return line.split(' ').map((text) => {
    next += 1;
    const startMs = next * 300;
    const emphasis = emphasised.includes(text);
    return {
      words: [next],
      text,
      emphasis,
      startMs,
      endMs: startMs + 250,
      highlightEndMs: startMs + 300,
    };
  });
}

const picked = (pages: CaptionUnit[][], fillers?: ReadonlySet<number>) =>
  pickEmphasis(fillers === undefined ? { pages } : { pages, fillers }).map((pick) => [
    pick.page,
    pick.text,
    pick.reason,
  ]);

describe('pickEmphasis', () => {
  it('puts a number first, then a name, then a contrast word', () => {
    expect(
      picked([
        page('I paid Priya $5,000 for nothing.'),
        page('and then I met Priya again'),
        page('it was never about money.'),
      ]),
    ).toEqual([
      [0, '$5,000', 'price'],
      [1, 'Priya', 'name'],
      [2, 'never', 'contrast word'],
    ]);
  });

  it('ranks percentages and years above plain numbers', () => {
    expect(picked([page('from 12 to 40% in 2024')])).toEqual([[0, '40%', 'percentage']]);
    expect(picked([page('since 2019 we had 12')])).toEqual([[0, '2019', 'year']]);
    expect(picked([page('a 100-minute film')])).toEqual([[0, '100-minute', 'number']]);
    expect(picked([page('the new Q4 model')])).toEqual([[0, 'Q4', 'name']]);
  });

  it('keeps a page with a hand-picked emphasis as it is', () => {
    expect(picked([page('we made $5,000 in March', ['March'])])).toEqual([]);
  });

  it('never picks fillers or function words', () => {
    const units = page('um so like the the and');
    expect(picked([units])).toEqual([]);
    const free = page('Free');
    expect(picked([page('this is it.'), free], new Set(free.flatMap((u) => u.words)))).toEqual([]);
  });

  it('reads a capital at a sentence start as a name only when it is one elsewhere', () => {
    expect(picked([page('Today we start.'), page('Mumbai is loud.')])).toEqual([]);
    expect(picked([page('we flew to Mumbai'), page('Mumbai is loud.')])).toEqual([
      [0, 'Mumbai', 'name'],
      [1, 'Mumbai', 'name'],
    ]);
  });

  it('guesses a punchline only after two quiet pages', () => {
    expect(
      picked([
        page('so we kept going'),
        page('and we kept going'),
        page('until it felt unstoppable.'),
      ]),
    ).toEqual([[2, 'unstoppable.', 'punchline']]);
  });

  it('marks the picked units, leaving the rest untouched', () => {
    const units = page('we made $5,000');
    const out = withPicks(units, pickEmphasis({ pages: [units] }));
    expect(out.map((unit) => unit.emphasis)).toEqual([false, false, true]);
    expect(out[0]).toBe(units[0]);
  });
});
