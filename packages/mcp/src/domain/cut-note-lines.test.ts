import { describe, expect, it } from 'vitest';
import { cutNoteLines } from './cut-note-lines.js';

describe('cutNoteLines', () => {
  it('prints nothing without notes', () => {
    expect(cutNoteLines(undefined)).toEqual([]);
  });

  it('explains takes, restarts, pace cuts and voice edges', () => {
    const lines = cutNoteLines({
      version: 1,
      takes: [
        {
          reason: 'Kept the last of 2 takes (at 8.0 s): fluent.',
          attempts: [
            {
              range: { startMs: 0, endMs: 2500 },
              text: 'Today I um want',
              flaws: ['1 filler'],
              kept: false,
            },
            {
              range: { startMs: 8000, endMs: 10_000 },
              text: 'Today I want',
              flaws: [],
              kept: true,
            },
          ],
        },
      ],
      restarts: [{ kind: 'long-word', atMs: 4000, text: '"but" lasts 0.9 s' }],
      tighten: [{ id: 'tighten-1', range: { startMs: 1230, endMs: 1560 }, reason: 'dead-air' }],
      voiceThresholdDb: -37,
      edgesMoved: 3,
      restartPartsHeard: 12,
    } as never);
    expect(lines).toEqual([
      'best takes (1 sentence said more than once; the other takes are retake cuts above):',
      '  1. Kept the last of 2 takes (at 8.0 s): fluent.',
      '     drop 0.00s–2.50s "Today I um want" (1 filler)',
      '     keep 8.00s–10.00s "Today I want"',
      'hidden-restart check (12 parts transcribed on their own):',
      '  4.00s "but" lasts 0.9 s',
      expect.stringMatching(/^optional pace cuts \(1; pauses over 0\.26 s/),
      '  tighten-1 1.23s–1.56s (startMs 1230, endMs 1560)',
      'cut edges set from the voice (-37 dBFS): 3 edges moved',
    ]);
  });
});
