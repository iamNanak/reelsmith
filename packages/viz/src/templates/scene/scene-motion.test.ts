import { canvasSize, type Canvas, type VizSpec } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { visualFrame } from '../../application/visual-frame.js';
import type { DisplayItem } from '../../domain/display-list.js';
import { ENTRANCE_NAMES } from '../../domain/entrances.js';
import { itemBox, transformBox } from '../../domain/item-box.js';
import { visualActiveRange } from '../../domain/motion.js';
import { boxContains, contentBox, safeBox, type Box } from '../../domain/safe-area.js';
import { frameAt, ofKind, visualOf, WINDOW, WORDS } from '../../../test/support/frames.js';
import { itemBounds } from '../../../test/support/item-bounds.js';
import type { Piece } from './slots.schema.js';

/** Words are spoken 300 ms apart from 1 s: word 2 starts at 1600, word 3 at 1900. */
const WORD_2_MS = 1600;
const WORD_3_MS = 1900;

type Cell = Extract<Piece['place'], string>;
const scene = (pieces: Piece[], layout: VizSpec['layout'] = 'full-screen') =>
  visualOf('scene', { pieces }, layout);
const fire = (id: string, place: Cell, atWord?: number): Piece => ({
  id,
  kind: 'emoji',
  value: '🔥',
  place,
  ...(atWord === undefined ? {} : { atWord }),
});
const paths = (visual: VizSpec, atMs: number) => ofKind(frameAt(visual, atMs), 'path');

describe('scene: arrows and lines wait for their pieces', () => {
  it('an arrow on word 1 waits for its `to` piece on word 2', () => {
    const arrow: Piece = { kind: 'arrow', from: 'a', to: 'b', atWord: 1 };
    const visual = scene([fire('a', 'left'), fire('b', 'right', 2), arrow]);
    expect(paths(visual, WORD_2_MS - 10)).toEqual([]);
    expect(paths(visual, WORD_2_MS + 100)).toHaveLength(1);
  });

  it('an arrow with no word follows its later end', () => {
    const arrow: Piece = { kind: 'arrow', from: 'a', to: 'b' };
    const visual = scene([fire('a', 'left'), fire('b', 'right', 3), arrow]);
    expect(paths(visual, WORD_3_MS - 10)).toEqual([]);
    expect(paths(visual, WORD_3_MS + 100)).toHaveLength(1);
  });
});

describe('scene: entrances finish before the visual leaves', () => {
  const number: Piece = { kind: 'number', value: '₹4.5L', place: 'center', atWord: 5 };
  const frame = (visual: VizSpec, canvas: Canvas, timing: { atMs: number; exitByMs?: number }) =>
    visualFrame({
      visual,
      theme: { id: 'test' },
      size: canvasSize(canvas),
      window: WINDOW,
      words: WORDS,
      ...timing,
    });
  const shown = (list: { items: readonly DisplayItem[] }) =>
    list.items.flatMap((item) => (item.kind === 'text' ? [item.text] : []));

  for (const canvas of ['9:16', '1:1'] as Canvas[]) {
    it(`a split's number on the last word shows its final text on the last frame (${canvas})`, () => {
      const range = visualActiveRange({ window: WINDOW, words: WORDS, hardCut: true });
      const last = frame(scene([number], 'split'), canvas, { atMs: range.endMs - 1 });
      expect(shown(last)).toEqual(['₹4.5L']);
    });
  }

  it('a number on the last word has counted up before a following visual cuts in', () => {
    const exitByMs = WINDOW.endMs + 100;
    const range = visualActiveRange({ window: WINDOW, words: WORDS, exitByMs });
    const last = frame(scene([number]), '9:16', { atMs: range.endMs - 1, exitByMs });
    expect(shown(last)).toEqual(['₹4.5L']);
  });
});

/** Where an item is drawn, transform included. */
function drawnBox(item: DisplayItem): Box | undefined {
  if (item.kind === 'rect') return undefined; // the wrapper's backdrop
  if (item.kind !== 'path') return itemBox(item, 1.25);
  const box = itemBounds(item);
  return box === undefined ? undefined : transformBox(box, item.transform);
}

const EDGE_CELLS: readonly Cell[] = [
  'top-left',
  'top',
  'top-right',
  'left',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
];
const CONNECTORS: readonly [Cell, Cell][] = [
  ['top-left', 'top-right'],
  ['bottom-left', 'bottom-right'],
  ['top-right', 'bottom-right'],
];

/** Every scene one entrance is tried in: a glyph and a label on each edge cell, and connectors. */
function scenesFor(entrance: Piece['entrance']): Piece[][] {
  const onCell = EDGE_CELLS.flatMap((cell): Piece[][] => [
    [{ ...fire('a', cell, 3), entrance }],
    [{ id: 'a', kind: 'text', value: 'Income tax', place: cell, atWord: 3, entrance }],
  ]);
  const joined = CONNECTORS.map(([from, to]): Piece[] => [
    fire('a', from),
    fire('b', to),
    { kind: 'arrow', from: 'a', to: 'b', atWord: 3, entrance },
  ]);
  return [...onCell, ...joined];
}

describe('scene: every entrance stays inside the grid', () => {
  for (const canvas of ['9:16', '16:9', '1:1'] as Canvas[]) {
    const grid = contentBox('full-screen', canvasSize(canvas));
    const safe = safeBox(canvasSize(canvas));
    it.each(ENTRANCE_NAMES)(`%s on every edge cell and on connectors (${canvas})`, (name) => {
      for (const pieces of scenesFor(name)) {
        for (let atMs = WORD_3_MS; atMs <= WORD_3_MS + 550; atMs += 25) {
          const where = `${JSON.stringify(pieces.at(-1))} at ${String(atMs)} ms`;
          const boxes = frameAt(scene(pieces), atMs, canvas).items.flatMap((item) => {
            const box = drawnBox(item);
            return box === undefined ? [] : [box];
          });
          expect(
            boxes.every((box) => boxContains(grid, box)),
            where,
          ).toBe(true);
          expect(
            boxes.every((box) => boxContains(safe, box)),
            where,
          ).toBe(true);
        }
      }
    });
  }
});
