import type { TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { WINDOW, WORDS } from '../../test/support/frames.js';
import { motionAt, type Motion } from '../domain/motion.js';
import type { VisualAction } from '../domain/steps-slot.js';
import { boardState, DIM_OPACITY, revealTexts } from './step-effects.js';

/** Words w0..w5 are spoken from 1000 ms, 300 ms apart (output ms); word n starts at 1000 + 300n. */
const wordAt = (n: number): number => 1000 + 300 * n;

function ctxAt(atMs: number, words: readonly TimelineWord[] = WORDS): { motion: Motion } {
  const motion = motionAt({ window: WINDOW, words }, atMs);
  if (motion === undefined) throw new Error('off screen');
  return { motion };
}

const ITEM_IN_MS = ctxAt(wordAt(0)).motion.timing.itemInMs;
/** Output ms at which an action on word n has finished easing in. */
const doneAt = (n: number): number => wordAt(n) + ITEM_IN_MS;

describe('boardState without actions', () => {
  it('has nothing and shows every target plainly', () => {
    for (const actions of [undefined, []]) {
      const board = boardState(actions, ctxAt(doneAt(5)));
      expect(board.has).toBe(false);
      expect(board.anyReveal).toBe(false);
      expect(board.title).toBeUndefined();
      expect(board.pill).toBeUndefined();
      expect(board.target('left')).toEqual({ shown: 1, waiting: false, dim: 1 });
    }
  });
});

describe('reveal', () => {
  const actions: VisualAction[] = [{ atWord: 2, do: 'reveal', target: 'right' }];

  it('keeps its target waiting until the word, then eases it in over itemInMs', () => {
    expect(boardState(actions, ctxAt(wordAt(1))).target('right')).toMatchObject({
      shown: 0,
      waiting: true,
    });
    const mid = boardState(actions, ctxAt(wordAt(2) + ITEM_IN_MS / 2)).target('right');
    expect(mid.waiting).toBe(false);
    expect(mid.shown).toBeGreaterThan(0);
    expect(mid.shown).toBeLessThan(1);
    expect(boardState(actions, ctxAt(doneAt(2))).target('right').shown).toBe(1);
  });

  it('leaves targets without their own reveal shown from the entrance', () => {
    const board = boardState(actions, ctxAt(wordAt(1)));
    expect(board.anyReveal).toBe(true);
    expect(board.target('left')).toEqual({ shown: 1, waiting: false, dim: 1 });
  });

  it('sets the shown text, and a later reveal with text replaces it', () => {
    const twice: VisualAction[] = [
      { atWord: 1, do: 'reveal', target: 'a', text: '₹18 L' },
      { atWord: 3, do: 'reveal', target: 'a', text: '₹24 L' },
    ];
    expect(boardState(twice, ctxAt(doneAt(1))).target('a')).toMatchObject({
      text: '₹18 L',
      textIn: 1,
    });
    const swapping = boardState(twice, ctxAt(wordAt(3) + ITEM_IN_MS / 2)).target('a');
    expect(swapping).toMatchObject({ shown: 1, text: '₹24 L' });
    expect(swapping.textIn).toBeGreaterThan(0);
    expect(swapping.textIn).toBeLessThan(1);
  });

  it('keeps the previous text to cross-fade from, with textIn easing from 0', () => {
    const twice: VisualAction[] = [
      { atWord: 1, do: 'reveal', target: 'a', text: '₹18 L' },
      { atWord: 3, do: 'reveal', target: 'a', text: '₹24 L' },
    ];
    expect(boardState(twice, ctxAt(doneAt(1))).target('a').prevText).toBeUndefined();
    expect(boardState(twice, ctxAt(wordAt(3))).target('a')).toMatchObject({
      text: '₹24 L',
      prevText: '₹18 L',
      textIn: 0,
    });
    expect(boardState(twice, ctxAt(doneAt(3))).target('a')).toMatchObject({
      prevText: '₹18 L',
      textIn: 1,
    });
  });

  it('names the most recently reached reveal', () => {
    const two: VisualAction[] = [
      { atWord: 1, do: 'reveal', target: '1' },
      { atWord: 3, do: 'reveal', target: '2' },
    ];
    expect(boardState(two, ctxAt(wordAt(0))).latestReveal).toBeUndefined();
    expect(boardState(two, ctxAt(doneAt(1))).latestReveal).toEqual({ id: '1', progress: 1 });
    expect(boardState(two, ctxAt(wordAt(3))).latestReveal).toEqual({ id: '2', progress: 0 });
  });

  it('lists every text the reveals on a target will show', () => {
    const actions: VisualAction[] = [
      { atWord: 1, do: 'reveal', target: 'a', text: '₹18 L' },
      { atWord: 2, do: 'reveal', target: 'b', text: 'x' },
      { atWord: 3, do: 'reveal', target: 'a' },
      { atWord: 4, do: 'pill', target: 'a', text: 'not a reveal' },
      { atWord: 5, do: 'reveal', target: 'a', text: '₹24 L' },
    ];
    expect(revealTexts(actions, 'a')).toEqual(['₹18 L', '₹24 L']);
    expect(revealTexts(undefined, 'a')).toEqual([]);
  });
});

describe('focus', () => {
  const actions: VisualAction[] = [
    { atWord: 1, do: 'focus', target: 'a' },
    { atWord: 3, do: 'focus', target: 'b' },
  ];

  it('lights its target and dims the rest to 0.35, easing over itemInMs', () => {
    const mid = boardState(actions, ctxAt(wordAt(1) + ITEM_IN_MS / 2));
    expect(mid.target('a').dim).toBe(1);
    expect(mid.target('b').dim).toBeLessThan(1);
    expect(mid.target('b').dim).toBeGreaterThan(DIM_OPACITY);
    const done = boardState(actions, ctxAt(doneAt(1)));
    expect(done.target('a').dim).toBe(1);
    expect(done.target('b').dim).toBeCloseTo(DIM_OPACITY);
    expect(done.target('c').dim).toBeCloseTo(DIM_OPACITY);
  });

  it('moves with the next focus', () => {
    const done = boardState(actions, ctxAt(doneAt(3)));
    expect(done.target('a').dim).toBeCloseTo(DIM_OPACITY);
    expect(done.target('b').dim).toBe(1);
    expect(done.target('c').dim).toBeCloseTo(DIM_OPACITY);
  });
});

describe('win and lose', () => {
  const actions: VisualAction[] = [
    { atWord: 1, do: 'win', target: 'b' },
    { atWord: 1, do: 'lose', target: 'a' },
  ];

  it('tone their targets, and lose also dims, to the end of the visual', () => {
    const board = boardState(actions, ctxAt(doneAt(5)));
    expect(board.target('b')).toMatchObject({ tone: { token: 'win', progress: 1 }, dim: 1 });
    expect(board.target('a').tone).toEqual({ token: 'lose', progress: 1 });
    expect(board.target('a').dim).toBeCloseTo(DIM_OPACITY);
    expect(board.target('c').tone).toBeUndefined();
  });
});

describe('title', () => {
  const actions: VisualAction[] = [
    { atWord: 1, do: 'focus', target: 'a' },
    { atWord: 1, do: 'win', target: 'a' },
    { atWord: 1, do: 'lose', target: 'b' },
    { atWord: 3, do: 'title', text: 'Next: rent' },
  ];

  it('replaces the title and clears focus, win and lose that came before it', () => {
    const before = boardState(actions, ctxAt(wordAt(3) - 1));
    expect(before.title).toBeUndefined();
    expect(before.target('b').dim).toBeCloseTo(DIM_OPACITY);
    const after = boardState(actions, ctxAt(doneAt(3)));
    expect(after.title).toEqual({ text: 'Next: rent', progress: 1 });
    expect(after.target('a')).toEqual({ shown: 1, waiting: false, dim: 1 });
    expect(after.target('b')).toEqual({ shown: 1, waiting: false, dim: 1 });
  });

  it('applies actions on one word in listed order', () => {
    const focusThenTitle: VisualAction[] = [
      { atWord: 2, do: 'focus', target: 'a' },
      { atWord: 2, do: 'title', text: 'T' },
    ];
    const titleThenFocus: VisualAction[] = [
      { atWord: 2, do: 'title', text: 'T' },
      { atWord: 2, do: 'focus', target: 'a' },
    ];
    expect(boardState(focusThenTitle, ctxAt(doneAt(2))).target('b').dim).toBe(1);
    expect(boardState(titleThenFocus, ctxAt(doneAt(2))).target('b').dim).toBeCloseTo(DIM_OPACITY);
  });
});

describe('a new title starts clean', () => {
  it('eases the pill out; a pill after the title shows its new pill', () => {
    const actions: VisualAction[] = [
      { atWord: 1, do: 'pill', text: 'Saves ₹6 L' },
      { atWord: 2, do: 'title', text: 'Next' },
      { atWord: 4, do: 'pill', text: 'Wins' },
    ];
    const fading = boardState(actions, ctxAt(wordAt(2) + ITEM_IN_MS / 2)).pill;
    expect(fading?.text).toBe('Saves ₹6 L');
    expect(fading?.progress).toBeGreaterThan(0);
    expect(fading?.progress).toBeLessThan(1);
    expect(boardState(actions, ctxAt(doneAt(2))).pill).toBeUndefined();
    expect(boardState(actions, ctxAt(doneAt(4))).pill).toEqual({ text: 'Wins', progress: 1 });
  });
});

describe('a winner', () => {
  it('is never dimmed: outside the focus its dim eases to 1', () => {
    const actions: VisualAction[] = [
      { atWord: 1, do: 'focus', target: 'left' },
      { atWord: 3, do: 'win', target: 'right' },
    ];
    expect(boardState(actions, ctxAt(wordAt(3))).target('right').dim).toBeCloseTo(DIM_OPACITY);
    const mid = boardState(actions, ctxAt(wordAt(3) + ITEM_IN_MS / 2)).target('right').dim;
    expect(mid).toBeGreaterThan(DIM_OPACITY);
    expect(mid).toBeLessThan(1);
    expect(boardState(actions, ctxAt(doneAt(3))).target('right').dim).toBe(1);
    expect(boardState(actions, ctxAt(doneAt(3))).target('left').dim).toBe(1);
  });
});

describe('pill', () => {
  it('shows its text from its word, and a later pill replaces it', () => {
    const actions: VisualAction[] = [
      { atWord: 1, do: 'pill', text: 'Saves ₹6 L' },
      { atWord: 3, do: 'pill', text: 'Wins' },
    ];
    expect(boardState(actions, ctxAt(wordAt(0))).pill).toBeUndefined();
    expect(boardState(actions, ctxAt(doneAt(1))).pill).toEqual({ text: 'Saves ₹6 L', progress: 1 });
    expect(boardState(actions, ctxAt(doneAt(3))).pill).toEqual({
      text: 'Wins',
      progress: 1,
      prevText: 'Saves ₹6 L',
    });
  });

  it('a second title keeps the first as prevText, easing from 0', () => {
    const actions: VisualAction[] = [
      { atWord: 1, do: 'title', text: 'Rent' },
      { atWord: 3, do: 'title', text: 'EMI' },
    ];
    expect(boardState(actions, ctxAt(doneAt(1))).title).toEqual({ text: 'Rent', progress: 1 });
    expect(boardState(actions, ctxAt(wordAt(3))).title).toEqual({
      text: 'EMI',
      progress: 0,
      prevText: 'Rent',
    });
  });
});

describe('an action whose word is never shown', () => {
  it('never fires and does not throw', () => {
    const cut = WORDS.filter((w) => w.i < 4);
    const actions: VisualAction[] = [
      { atWord: 4, do: 'reveal', target: 'a' },
      { atWord: 5, do: 'focus', target: 'a' },
      { atWord: 5, do: 'title', text: 'never' },
    ];
    const board = boardState(actions, ctxAt(wordAt(3) + 600, cut));
    expect(board.title).toBeUndefined();
    expect(board.target('a')).toEqual({ shown: 0, waiting: true, dim: 1 });
    expect(board.target('b').dim).toBe(1);
  });
});
