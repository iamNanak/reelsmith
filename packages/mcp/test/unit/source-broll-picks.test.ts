import { describe, expect, it } from 'vitest';
import { picksOf, stageCommands } from '../../src/adapters/tools/source-broll.tool.js';
import { themeFor, type SourcedBeat } from '../../src/application/source-broll.js';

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

  it('frames documentary covers wide on white, and pins the hook split to its words', () => {
    const picks = picksOf([beat('b1', 'split', ['a']), beat('b2', 'cover', ['b'])], true);
    expect(picks).toMatchObject([
      { layout: 'split', pin: true },
      { layout: 'full-screen', frame: 'wide' },
    ]);
    expect(picks[0]).not.toHaveProperty('frame');
  });
});

describe('themeFor', () => {
  it('puts stage cards on paper, opaque covers on cover, the rest on the default', () => {
    expect(themeFor({ treatment: 'stage', template: 'key-word' })).toBe('paper');
    expect(themeFor({ treatment: 'cover', template: 'short-list' })).toBe('cover');
    expect(themeFor({ treatment: 'cover', template: 'photo' })).toBe('style-default');
    expect(themeFor({ treatment: 'overlay', template: 'key-word' })).toBe('style-default');
  });
});

describe('stageCommands', () => {
  it('adds a stage only for a stage beat whose card is ready', () => {
    const card = (id: string, visual: boolean) =>
      ({
        beat: {
          id,
          startWord: 4,
          endWord: 6,
          treatment: 'stage',
          stage: { position: 'right', scale: 0.45 },
        },
        idea: { treatment: 'stage' },
        status: visual ? 'ready' : 'needs',
        ...(visual ? { visual: { id: `broll-${id}` } } : {}),
      }) as unknown as SourcedBeat;
    expect(stageCommands([card('b2', true), card('b3', false)])).toEqual([
      {
        op: 'add_stage',
        stage: {
          id: 'stage-b2',
          anchor: { startWord: 4, endWord: 6 },
          speaker: { position: 'right', scale: 0.45 },
        },
      },
    ]);
  });
});
