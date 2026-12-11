import { describe, expect, it } from 'vitest';
import { resolveCadence } from './director-cadence.js';
import { planStages, scheduleStaged } from './director-stages.js';
import type { BeatIdea, DirectorBeat } from './director-types.js';

const beat = (id: string, treatment: DirectorBeat['treatment'], more = {}): DirectorBeat => ({
  id,
  startWord: 1,
  endWord: 3,
  startMs: 0,
  endMs: 1_000,
  text: 'x',
  treatment,
  why: 'y',
  ...more,
});

describe('planStages', () => {
  it('turns stage beats into plan stages with their speaker place', () => {
    const stages = planStages([
      beat('b1', 'speaker'),
      beat('b2', 'stage', { stage: { position: 'right', scale: 0.45 } }),
      beat('b3', 'cover'),
      beat('b4', 'stage'),
    ]);
    expect(stages).toEqual([
      {
        id: 'stage-b2',
        anchor: { startWord: 1, endWord: 3 },
        speaker: { position: 'right', scale: 0.45 },
      },
      { id: 'stage-b4', anchor: { startWord: 1, endWord: 3 } },
    ]);
  });
});

describe('scheduleStaged hook', () => {
  const line = (n: number, startMs: number) => ({
    id: `b${String(n)}`,
    startWord: n * 3,
    endWord: n * 3 + 2,
    startMs,
    endMs: startMs + 2_000,
    text: 'x',
  });
  const photo = (query: string, startWord: number) =>
    ({
      route: 'stock',
      treatment: 'cover',
      template: 'photo',
      layout: 'full-screen',
      ...{ startWord, endWord: startWord + 2, query, onScreen: query, why: 'w' },
      timing: { kind: 'lead', leadMs: 200 },
      score: 3,
    }) as unknown as BeatIdea;

  it('borrows a picture said soon after when the hook line has none, and never shows it again', () => {
    const lines = [line(0, 0), line(1, 2_000), line(2, 4_000), line(3, 6_000)];
    const beats = scheduleStaged({
      lines,
      ideas: new Map([['b1', [photo('cinema', 3)]]]),
      wordAt: (i) => ({ startMs: i * 600, endMs: i * 600 + 500 }),
      durationMs: 8_000,
      cadence: resolveCadence('documentary'),
    });
    expect(beats[0]).toMatchObject({
      treatment: 'split',
      idea: { query: 'cinema', startWord: 0, endWord: 2, layout: 'split' },
    });
    expect(beats.filter((b) => b.idea?.query === 'cinema')).toHaveLength(1);
  });
});
