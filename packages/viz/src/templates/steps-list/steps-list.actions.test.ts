import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { motionAt } from '../../domain/motion.js';
import { frameAt, ofKind, texts, visualOf, WINDOW, WORDS } from '../../../test/support/frames.js';

/** Words w0..w5 are spoken from 1000 ms, 300 ms apart; an action on word n eases in after it. */
const wordAt = (n: number): number => 1000 + 300 * n;
const ITEM_IN_MS = motionAt({ window: WINDOW, words: WORDS }, wordAt(0))?.timing.itemInMs ?? 0;
const doneAt = (n: number): number => wordAt(n) + ITEM_IN_MS;

const steps = ['Hook fast', 'Cut pauses', 'Ask a question'];
const list = (actions?: unknown[], extra: Record<string, unknown> = {}) =>
  visualOf('steps-list', { steps, ...extra, ...(actions ? { actions } : {}) });

const fills = (frame: DisplayList) => ofKind(frame, 'path').map((p) => p.fill);
const label = (frame: DisplayList, text: string) =>
  ofKind(frame, 'text').find((t) => t.text === text);

describe('steps-list actions', () => {
  it("draws exactly today's steps when actions are absent or empty", () => {
    for (const atMs of [1000, 1500, 2160, 2700]) {
      expect(frameAt(list([]), atMs)).toEqual(frameAt(list(), atMs));
    }
  });

  it('declares its steps by number and reports unknown targets', () => {
    const bad = list([{ atWord: 1, do: 'focus', target: 'Hook fast' }]);
    expect(validateVisual(bad)).toEqual([
      expect.objectContaining({ code: 'ACTION_TARGET_UNKNOWN' }),
    ]);
    expect(validateVisual(list([{ atWord: 1, do: 'focus', target: '1' }]))).toEqual([]);
  });

  it('reports target "0" and one past the last step ("4" of three) as unknown', () => {
    for (const target of ['0', '4']) {
      expect(validateVisual(list([{ atWord: 1, do: 'focus', target }]))).toEqual([
        expect.objectContaining({ code: 'ACTION_TARGET_UNKNOWN' }),
      ]);
    }
  });

  describe('with reveals', () => {
    const reveals = list([
      { atWord: 2, do: 'reveal', target: '2' },
      { atWord: 4, do: 'reveal', target: '3' },
    ]);

    it('ticks each targeted step in on its word instead of the even spread', () => {
      expect(texts(frameAt(reveals, wordAt(2) - 10))).toEqual(['1', 'Hook fast']);
      expect(texts(frameAt(reveals, doneAt(2)))).toEqual(['1', 'Hook fast', '2', 'Cut pauses']);
      expect(texts(frameAt(reveals, wordAt(4) - 10))).toEqual([
        '1',
        'Hook fast',
        '2',
        'Cut pauses',
      ]);
      expect(texts(frameAt(reveals, doneAt(4)))).toHaveLength(6);
    });

    it('keeps one accent: the newest revealed step', () => {
      expect(fills(frameAt(reveals, wordAt(2) - 10))).toEqual(['accent']);
      expect(fills(frameAt(reveals, doneAt(2)))).toEqual(['neutral', 'accent']);
      expect(fills(frameAt(reveals, doneAt(4)))).toEqual(['neutral', 'neutral', 'accent']);
    });
  });

  it('replaces a step with its reveal text, at one size before and after', () => {
    const swap = list([
      { atWord: 1, do: 'reveal', target: '1' },
      { atWord: 3, do: 'reveal', target: '1', text: 'Hook them early' },
    ]);
    const before = label(frameAt(swap, doneAt(1)), 'Hook fast');
    const after = label(frameAt(swap, doneAt(3)), 'Hook them early');
    expect(before?.font.sizePx).toBe(after?.font.sizePx);
    expect(before?.y).toBe(after?.y);
    expect(texts(frameAt(swap, doneAt(3)))).not.toContain('Hook fast');
  });

  it('dims all but the focus and colours the winner badge', () => {
    const visual = list([
      { atWord: 4, do: 'focus', target: '2' },
      { atWord: 4, do: 'win', target: '2' },
    ]);
    const frame = frameAt(visual, doneAt(4));
    const ratio =
      (label(frame, 'Hook fast')?.opacity ?? 1) / (label(frame, 'Cut pauses')?.opacity ?? 1);
    expect(ratio).toBeCloseTo(0.35, 2);
    expect(fills(frame)).toEqual(['neutral', 'win', 'accent']);
    expect(label(frame, 'Cut pauses')?.color).toBe('win');
    expect(label(frame, '2')?.color).toBe('background');
  });

  it('shows a pill under the steps and a new title, with room kept for both', () => {
    const visual = list(
      [
        { atWord: 3, do: 'title', text: 'Do these' },
        { atWord: 4, do: 'pill', text: 'Takes ten minutes' },
      ],
      { title: 'Three steps' },
    );
    const early = frameAt(visual, doneAt(1));
    const late = frameAt(visual, doneAt(4));
    expect(texts(early)).toContain('Three steps');
    expect(texts(late)).toEqual(expect.arrayContaining(['Do these', 'Takes ten minutes']));
    expect(texts(late)).not.toContain('Three steps');
    expect(label(early, 'Hook fast')?.y).toBe(label(late, 'Hook fast')?.y);
    const pill = ofKind(late, 'rect').find((r) => r.fill === 'win');
    const lastStep = label(late, 'Ask a question')?.y ?? Infinity;
    expect(pill?.y).toBeGreaterThan(lastStep);
    expect(validateVisual(visual)).toEqual([]);
  });
});
