import { canvasSize, type Canvas, type TimelineWord, type VizSpec } from '@reelsmith/schema';
import type { DisplayItem, DisplayList, DisplayText } from '../../src/index.js';
import { visualFrame } from '../../src/index.js';

/** Test helpers: a visual anchored on six words spoken 300 ms apart from 1 s. */

export const WORDS: readonly TimelineWord[] = [0, 1, 2, 3, 4, 5].map((i) => {
  const startMs = 1000 + i * 300;
  return {
    i,
    text: `w${String(i)}`,
    emphasis: i === 3,
    source: { startMs, endMs: startMs + 260 },
    output: { startMs, endMs: startMs + 260 },
  };
});

export const WINDOW = { startMs: 1000, endMs: 2760 } as const;
/** End of the emphasised word: where values settle. */
export const SETTLE_AT_MS = 2160;

export function visualOf(
  template: string,
  data: Record<string, unknown>,
  layout: VizSpec['layout'] = 'full-screen',
): VizSpec {
  return { template, anchor: { startWord: 0, endWord: 5 }, layout, data, theme: 'style-default' };
}

export function frameAt(visual: VizSpec, atMs: number, canvas: Canvas = '9:16'): DisplayList {
  return visualFrame({
    visual,
    theme: { id: 'test' },
    size: canvasSize(canvas),
    atMs,
    window: WINDOW,
    words: WORDS,
  });
}

export function texts(list: DisplayList): string[] {
  return list.items.filter((i): i is DisplayText => i.kind === 'text').map((i) => i.text);
}

export function ofKind<K extends DisplayItem['kind']>(
  list: DisplayList,
  kind: K,
): Extract<DisplayItem, { kind: K }>[] {
  return list.items.filter((i): i is Extract<DisplayItem, { kind: K }> => i.kind === kind);
}
