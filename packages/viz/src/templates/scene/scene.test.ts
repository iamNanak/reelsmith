import { canvasSize, CanvasSchema, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { findTemplate } from '../../application/templates.js';
import { validateVisual } from '../../application/validate-visual.js';
import { visualFrame } from '../../application/visual-frame.js';
import type { DisplayImage, DisplayItem, DisplayList } from '../../domain/display-list.js';
import { contentBox, type Box } from '../../domain/safe-area.js';
import {
  frameAt,
  ofKind,
  SETTLE_AT_MS,
  texts,
  visualOf,
  WINDOW,
  WORDS,
} from '../../../test/support/frames.js';
import type { Piece } from './slots.schema.js';

/** Test words are spoken 300 ms apart from 1 s (output ms): word 3 starts at 1900. */
const WORD_3_MS = 1900;
/** A piece's own entrance (pop, fade, draw-on, count-up) runs 400 ms at most. */
const AFTER_ENTRANCE_MS = WORD_3_MS + 450;

const scene = (pieces: Piece[], extra: Record<string, unknown> = {}) =>
  visualOf('scene', { pieces, ...extra });
const emoji = (id: string, place: Piece['place'], atWord?: number): Piece => ({
  id,
  kind: 'emoji',
  value: '🔥',
  place,
  ...(atWord === undefined ? {} : { atWord }),
});
const images = (list: DisplayList) => ofKind(list, 'image');
const boxOf = (image: DisplayImage): Box => image;
interface Point {
  readonly x: number;
  readonly y: number;
}
const centre = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

describe('scene: example', () => {
  const template = findTemplate('scene');

  it('says what data it takes', () => {
    expect(template?.summary).toMatch(
      /Data: title\?, pieces \(1–6, arrows and lines included: \{ id\?, kind: icon\|emoji\|text\|number\|arrow\|line, value, atWord\?, entrance\?, place: cell or \{ nextTo, side\? \}, from\/to for arrow\|line \}\)$/u,
    );
  });

  it('validates and draws on every canvas and layout', () => {
    for (const canvas of CanvasSchema.options) {
      for (const layout of ['full-screen', 'split'] as const) {
        const visual = visualOf('scene', template?.example ?? {}, layout);
        expect(validateVisual(visual, { size: canvasSize(canvas) })).toEqual([]);
        expect(frameAt(visual, SETTLE_AT_MS + 400, canvas).items.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('scene: pieces appear on their words', () => {
  const visual = scene([emoji('a', 'left'), emoji('b', 'center'), emoji('c', 'right', 3)]);

  it('draws nothing of a piece before its word, then the piece at its cell centre', () => {
    expect(images(frameAt(visual, WORD_3_MS - 100))).toHaveLength(2);
    const shown = images(frameAt(visual, AFTER_ENTRANCE_MS)).map(boxOf).map(centre);
    const grid = contentBox('full-screen', canvasSize('9:16'));
    const cellCentre = (col: number) => ({
      x: grid.x + ((col + 0.5) * grid.width) / 3,
      y: grid.y + (1.5 * grid.height) / 3,
    });
    shown.forEach((at, col) => {
      expect(at.x).toBeCloseTo(cellCentre(col).x, 6);
      expect(at.y).toBeCloseTo(cellCentre(col).y, 6);
    });
  });

  it('shows a piece whose word is cut from the next spoken word', () => {
    const cut = scene([emoji('a', 'left'), emoji('b', 'right', 2)]);
    const at = (atMs: number) =>
      visualFrame({
        visual: cut,
        theme: { id: 'test' },
        size: canvasSize('9:16'),
        atMs,
        window: WINDOW,
        words: WORDS.filter((word) => word.i !== 2),
      });
    expect(images(at(WORD_3_MS - 50))).toHaveLength(1);
    expect(images(at(AFTER_ENTRANCE_MS))).toHaveLength(2);
  });

  it('shows a piece whose word is never spoken from the start', () => {
    const late = scene([emoji('a', 'left'), emoji('b', 'right', 9)]);
    expect(images(frameAt(late, 1100))).toHaveLength(2);
  });
});

describe('scene: colour', () => {
  const visual = scene([
    { id: 'a', kind: 'text', value: 'Me', place: 'left' },
    { id: 'b', kind: 'text', value: 'Bank', place: 'right', atWord: 3 },
    { kind: 'arrow', from: 'a', to: 'b', atWord: 3 },
  ]);
  const accented = (list: DisplayList) =>
    ofKind(list, 'text')
      .filter((item) => item.color === 'accent')
      .map((item) => item.text);

  it('puts the accent on the newest piece only; arrows stay in the text colour', () => {
    expect(accented(frameAt(visual, 1500))).toEqual(['Me']);
    const settled = frameAt(visual, AFTER_ENTRANCE_MS);
    expect(accented(settled)).toEqual(['Bank']);
    expect(ofKind(settled, 'path').map((path) => path.stroke?.color)).toEqual(['text']);
  });

  it('keeps exactly one accent on every frame while a new piece enters', () => {
    for (let atMs = 1100; atMs <= AFTER_ENTRANCE_MS; atMs += 10) {
      expect(accented(frameAt(visual, atMs)), `at ${String(atMs)} ms`).toHaveLength(1);
    }
    expect(accented(frameAt(visual, WORD_3_MS + 100))).toEqual(['Me']);
  });
});

describe('scene: arrows and lines', () => {
  const arrow = (to: string): Piece => ({ kind: 'arrow', from: 'a', to, atWord: 3 });
  const grid = (to: string) =>
    scene([
      emoji('a', 'top-left'),
      emoji('b', 'center'),
      emoji('c', 'top'),
      emoji('d', 'left'),
      arrow(to),
    ]);

  it('draws on: trim.end grows from 0 to 1 over the same path', () => {
    const path = (atMs: number) => ofKind(frameAt(grid('c'), atMs), 'path')[0];
    const trimEnd = (atMs: number) => path(atMs)?.trim?.end ?? NaN;
    expect(path(WORD_3_MS - 50)).toBeUndefined();
    const early = trimEnd(WORD_3_MS + 40);
    const mid = trimEnd(WORD_3_MS + 200);
    expect(early).toBeGreaterThanOrEqual(0);
    expect(mid).toBeGreaterThan(early);
    expect(mid).toBeLessThan(1);
    const done = path(AFTER_ENTRANCE_MS);
    expect(done?.trim?.end ?? 1).toBe(1);
    expect(done?.d).toBe(path(WORD_3_MS + 200)?.d);
    expect(done?.stroke).toMatchObject({ color: 'text', cap: 'round', join: 'round' });
  });

  /** The grid from the top-left and centre glyphs: a cell is the step between their centres. */
  const gridFrom = (topLeft: Box, middle: Box): Box => {
    const [a, b] = [centre(topLeft), centre(middle)];
    const [cellW, cellH] = [b.x - a.x, b.y - a.y];
    return { x: a.x - cellW / 2, y: a.y - cellH / 2, width: 3 * cellW, height: 3 * cellH };
  };
  const inside = (box: Box, p: Point) =>
    p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;
  const points = (d: string) => {
    const n = (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);
    return Array.from({ length: n.length / 2 }, (_, k) => ({
      x: n[2 * k] ?? 0,
      y: n[2 * k + 1] ?? 0,
    }));
  };

  const cases: [string, string][] = [
    ['same row', 'c'],
    ['same column', 'd'],
    ['diagonal', 'b'],
  ];
  for (const canvas of ['9:16', '16:9'] as Canvas[]) {
    for (const [name, to] of cases) {
      it(`starts and ends clear of both glyphs and inside the grid (${name}, ${canvas})`, () => {
        const list = frameAt(grid(to), AFTER_ENTRANCE_MS, canvas);
        const glyphs = new Map(
          images(list).map((image, k) => [['a', 'b', 'c', 'd'][k] ?? '', boxOf(image)]),
        );
        const gridBox = gridFrom(glyphs.get('a') as Box, glyphs.get('b') as Box);
        const all = points(ofKind(list, 'path')[0]?.d ?? '');
        const [start, end] = all as [Point, Point];
        for (const glyph of [glyphs.get('a'), glyphs.get(to)] as Box[]) {
          expect(inside(glyph, start)).toBe(false);
          expect(inside(glyph, end)).toBe(false);
        }
        for (const p of all) expect(inside(gridBox, p)).toBe(true);
      });
    }
  }
});

describe('scene: entrances', () => {
  const pieces = (entrance?: Piece['entrance']): Piece[] => [
    { ...emoji('a', 'left', 3), ...(entrance === undefined ? {} : { entrance }) },
    emoji('b', 'right', 3),
  ];
  const mid = (entrance?: Piece['entrance']): DisplayItem[] =>
    images(frameAt(scene(pieces(entrance)), WORD_3_MS + 150));

  it("changes only that piece's items mid-entrance", () => {
    const plain = mid();
    const sliding = mid('slide-left');
    expect(sliding).toHaveLength(2);
    expect(sliding[0]).not.toEqual(plain[0]);
    expect(sliding[1]).toEqual(plain[1]);
    expect(frameAt(scene(pieces('slide-left')), AFTER_ENTRANCE_MS)).toEqual(
      frameAt(scene(pieces()), AFTER_ENTRANCE_MS),
    );
  });

  it('counts a number up and shows its final text, at one size, once it settles', () => {
    const visual = scene([{ kind: 'number', value: '₹4.5L', place: 'center', atWord: 3 }]);
    const counting = ofKind(frameAt(visual, WORD_3_MS + 150), 'text')[0];
    const settled = ofKind(frameAt(visual, AFTER_ENTRANCE_MS), 'text')[0];
    expect(counting?.text).not.toBe('₹4.5L');
    expect(counting?.text).toMatch(/^₹\d\.\dL$/u);
    expect(settled?.text).toBe('₹4.5L');
    expect(counting?.font.sizePx).toBe(settled?.font.sizePx);
    expect(texts(frameAt(visual, AFTER_ENTRANCE_MS))).toEqual(['₹4.5L']);
  });
});
