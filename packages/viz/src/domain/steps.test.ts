import type { TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { WINDOW, WORDS } from '../../test/support/frames.js';
import { motionAt, type Motion, type SpokenWord } from './motion.js';
import { activeSteps, stepStartMs } from './steps.js';
import { actionsSlot } from './steps-slot.js';

function spokenOf(words: readonly TimelineWord[]): SpokenWord[] {
  return words
    .filter((w) => w.joinedTo === undefined)
    .map((w) => ({
      i: w.i,
      text: w.text,
      startMs: w.output.startMs - 1000,
      endMs: w.output.endMs - 1000,
    }));
}

function motionWith(words: readonly TimelineWord[], atMs: number): Motion {
  const motion = motionAt({ window: WINDOW, words }, atMs);
  if (motion === undefined) throw new Error('off screen');
  return motion;
}

describe('stepStartMs', () => {
  it('is the start of the word the step names', () => {
    expect(stepStartMs({ atWord: 3, do: 'reveal' }, spokenOf(WORDS))).toBe(900);
  });

  it('fires at the next kept word when its word was cut', () => {
    const kept = WORDS.filter((w) => w.i !== 3);
    expect(stepStartMs({ atWord: 3, do: 'reveal' }, spokenOf(kept))).toBe(1200);
  });

  it('never fires past the last kept word, or without words', () => {
    expect(stepStartMs({ atWord: 6, do: 'reveal' }, spokenOf(WORDS))).toBeUndefined();
    expect(stepStartMs({ atWord: 0, do: 'reveal' }, undefined)).toBeUndefined();
  });

  it('fires at the next shown word when its word is joined into a replace span', () => {
    const joined = WORDS.map((w) => (w.i === 3 ? { ...w, joinedTo: 2 } : w));
    expect(stepStartMs({ atWord: 3, do: 'reveal' }, spokenOf(joined))).toBe(1200);
  });
});

describe('activeSteps', () => {
  const steps = [
    { atWord: 2, do: 'win' as const, target: 'b' },
    { atWord: 2, do: 'lose' as const, target: 'a' },
    { atWord: 9, do: 'pill' as const },
  ];

  it('keeps listed order for steps on the same word and skips unreachable ones', () => {
    const active = activeSteps(steps, motionWith(WORDS, 2000));
    expect(active.map((a) => a.step.do)).toEqual(['win', 'lose']);
  });

  it('is empty before the word is spoken', () => {
    expect(activeSteps(steps, motionWith(WORDS, 1100))).toEqual([]);
  });

  it('eases from 0 at the step start to 1 after itemInMs', () => {
    const startAbs = 1000 + 600; // word 2 output start
    const at = (abs: number) => activeSteps(steps, motionWith(WORDS, abs))[0]?.progress;
    expect(at(startAbs)).toBe(0);
    const itemInMs = motionWith(WORDS, startAbs).timing.itemInMs;
    expect(at(startAbs + itemInMs)).toBe(1);
  });
});

describe('actionsSlot', () => {
  it('accepts up to 12 steps, rejects more or unknown keys', () => {
    const step = { atWord: 0, do: 'reveal' };
    expect(actionsSlot.safeParse(undefined).success).toBe(true);
    expect(actionsSlot.safeParse(Array.from({ length: 12 }, () => step)).success).toBe(true);
    expect(actionsSlot.safeParse(Array.from({ length: 13 }, () => step)).success).toBe(false);
    expect(actionsSlot.safeParse([{ ...step, extra: 1 }]).success).toBe(false);
    expect(actionsSlot.safeParse([{ atWord: 0, do: 'spin' }]).success).toBe(false);
  });
});
