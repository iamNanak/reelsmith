import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { motionAt } from '../../domain/motion.js';
import { frameAt, ofKind, texts, visualOf, WINDOW, WORDS } from '../../../test/support/frames.js';

/** Words w0..w5 are spoken from 1000 ms, 300 ms apart; an action on word n eases in after it. */
const wordAt = (n: number): number => 1000 + 300 * n;
const ITEM_IN_MS = motionAt({ window: WINDOW, words: WORDS }, wordAt(0))?.timing.itemInMs ?? 0;
const doneAt = (n: number): number => wordAt(n) + ITEM_IN_MS;

const items = ['Hook fast', 'Cut pauses', 'Ask a question'];
const list = (
  actions?: unknown[],
  extra: Record<string, unknown> = {},
  layout: 'lower-plate' | 'full-screen' = 'lower-plate',
) => visualOf('short-list', { items, ...extra, ...(actions ? { actions } : {}) }, layout);

const fills = (frame: DisplayList) => ofKind(frame, 'path').map((p) => p.fill);
/** The first line of an item (a cover may wrap it). */
const lineOf = (frame: DisplayList, text: string) =>
  ofKind(frame, 'text').find((t) => text.startsWith(t.text));
const opacityOf = (frame: DisplayList, text: string) => lineOf(frame, text)?.opacity ?? 1;

describe('short-list actions', () => {
  it("draws exactly today's list when actions are absent or empty", () => {
    for (const atMs of [1000, 1500, 2160, 2700]) {
      expect(frameAt(list([]), atMs)).toEqual(frameAt(list(), atMs));
    }
  });

  it('declares its items by 1-based position and reports unknown targets', () => {
    const bad = list([{ atWord: 1, do: 'focus', target: '4' }]);
    expect(validateVisual(bad)).toEqual([
      expect.objectContaining({ code: 'ACTION_TARGET_UNKNOWN' }),
    ]);
    expect(validateVisual(list([{ atWord: 1, do: 'focus', target: '3' }]))).toEqual([]);
  });

  describe('with reveals', () => {
    const reveals = list([
      { atWord: 1, do: 'reveal', target: '2' },
      { atWord: 3, do: 'reveal', target: '3' },
    ]);

    it('shows each targeted item on its word; untargeted items from the entrance', () => {
      expect(texts(frameAt(reveals, wordAt(1) - 10))).toEqual(['Hook fast']);
      expect(texts(frameAt(reveals, doneAt(1)))).toEqual(['Hook fast', 'Cut pauses']);
      expect(texts(frameAt(reveals, wordAt(3) - 10))).toEqual(['Hook fast', 'Cut pauses']);
      expect(texts(frameAt(reveals, doneAt(3)))).toEqual(items);
    });

    it('keeps one accent: the untargeted item first, then the newest revealed', () => {
      expect(fills(frameAt(reveals, wordAt(1) - 10))).toEqual(['accent']);
      expect(fills(frameAt(reveals, doneAt(1)))).toEqual(['neutral', 'accent']);
      expect(fills(frameAt(reveals, doneAt(3)))).toEqual(['neutral', 'neutral', 'accent']);
    });

    it('keeps every item at its place before and after the reveals', () => {
      const ys = (frame: DisplayList) => ofKind(frame, 'text').map((t) => [t.text, t.y]);
      const all = new Map(ys(frameAt(reveals, doneAt(3))) as [string, number][]);
      for (const [text, y] of ys(frameAt(reveals, doneAt(1))))
        expect(all.get(String(text))).toBe(y);
    });
  });

  it("replaces an item's text with a reveal text, sized for the longer one from the start", () => {
    const swap = list([
      { atWord: 1, do: 'reveal', target: '2' },
      { atWord: 3, do: 'reveal', target: '2', text: 'Cut every pause' },
    ]);
    const before = frameAt(swap, doneAt(1));
    const after = frameAt(swap, doneAt(3));
    expect(texts(before)).toContain('Cut pauses');
    expect(texts(after)).toEqual(['Hook fast', 'Cut every pause', 'Ask a question']);
    const sizes = (frame: DisplayList) => ofKind(frame, 'text').map((t) => t.font.sizePx);
    expect(new Set([...sizes(before), ...sizes(after)]).size).toBe(1);
    const mid = texts(frameAt(swap, wordAt(3) + ITEM_IN_MS / 2));
    expect(mid).toEqual(expect.arrayContaining(['Cut pauses', 'Cut every pause']));
  });

  it('dims every item but the focus', () => {
    const focused = frameAt(list([{ atWord: 4, do: 'focus', target: '2' }]), doneAt(4));
    const ratio = opacityOf(focused, 'Hook fast') / opacityOf(focused, 'Cut pauses');
    expect(ratio).toBeCloseTo(0.35, 2);
    expect(opacityOf(focused, 'Ask a question')).toBeCloseTo(opacityOf(focused, 'Hook fast'), 5);
  });

  it('colours a winner and a loser, and shows a pill and a new title', () => {
    const visual = list(
      [
        { atWord: 3, do: 'win', target: '1' },
        { atWord: 3, do: 'lose', target: '3' },
        // Listed order: the title (which clears a pill) first, then the pill shows fresh.
        { atWord: 4, do: 'title', text: 'Do these' },
        { atWord: 4, do: 'pill', text: 'Do all three' },
      ],
      { title: 'What works' },
      'full-screen',
    );
    const toned = frameAt(visual, wordAt(4) - 1);
    const colour = (text: string) => lineOf(toned, text)?.color;
    expect([colour('Hook fast'), colour('Cut pauses'), colour('Ask a question')]).toEqual([
      'win',
      'text',
      'lose',
    ]);
    expect(fills(toned)).toEqual(['win', 'neutral', 'lose']);
    expect(opacityOf(toned, 'Ask a question') / opacityOf(toned, 'Hook fast')).toBeCloseTo(0.35, 2);
    expect(texts(toned)).toContain('What works');
    // The title clears win and lose.
    const frame = frameAt(visual, doneAt(4));
    expect(fills(frame)).toEqual(['neutral', 'neutral', 'accent']);
    expect(texts(frame)).toEqual(expect.arrayContaining(['Do these', 'Do all three']));
    expect(texts(frame)).not.toContain('What works');
    expect(ofKind(frame, 'rect').map((r) => r.fill)).toContain('win');
    expect(validateVisual(visual)).toEqual([]);
    // A lower plate has no room for a title, three items and a pill.
    const plate = list(visual.data.actions as unknown[], { title: 'What works' });
    expect(validateVisual(plate).map((i) => i.code)).toEqual(['TOO_DENSE']);
  });

  it('cross-fades a second pill from the first', () => {
    const visual = list(
      [
        { atWord: 2, do: 'pill', text: 'Do one' },
        { atWord: 4, do: 'pill', text: 'Do all' },
      ],
      {},
      'full-screen',
    );
    const swapping = frameAt(visual, wordAt(4) + ITEM_IN_MS / 3);
    const pillOpacity = (text: string) => lineOf(swapping, text)?.opacity ?? 0;
    expect(pillOpacity('Do one')).toBeGreaterThan(0);
    expect(pillOpacity('Do one')).toBeLessThan(1);
    expect(pillOpacity('Do all')).toBeGreaterThan(0);
    expect(texts(frameAt(visual, doneAt(4)))).not.toContain('Do one');
  });
});
