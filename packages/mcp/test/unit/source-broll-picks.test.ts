import { describe, expect, it } from 'vitest';
import { picksOf } from '../../src/adapters/tools/source-broll.tool.js';
import type { SourcedBeat } from '../../src/application/source-broll.js';

const beat = (id: string, treatment: string, ids: string[]) =>
  ({
    beat: { id },
    idea: { treatment, startWord: 1, endWord: 2 },
    status: 'pick',
    candidates: ids.map((c) => ({ id: c })),
  }) as unknown as SourcedBeat;

describe('picksOf', () => {
  it('never picks the same picture for two beats', () => {
    const picks = picksOf(
      [beat('b1', 'cover', ['a', 'b']), beat('b2', 'cover', ['a', 'c'])],
      false,
    );
    expect(picks.map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('frames documentary covers wide on white, and leaves the hook split as it is', () => {
    const picks = picksOf([beat('b1', 'split', ['a']), beat('b2', 'cover', ['b'])], true);
    expect(picks).toMatchObject([{ layout: 'split' }, { layout: 'full-screen', frame: 'wide' }]);
    expect(picks[0]).not.toHaveProperty('frame');
  });
});
