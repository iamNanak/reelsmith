import { describe, expect, it } from 'vitest';
import { planStages } from './director-stages.js';
import type { DirectorBeat } from './director-types.js';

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
