import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { itemBox } from '../../domain/item-box.js';
import { contentBox, type Box } from '../../domain/safe-area.js';
import { frameAt, ofKind, visualOf } from '../../../test/support/frames.js';
import { crossedCells } from './scene-grid.js';
import type { Piece } from './slots.schema.js';

/** Every piece entrance here is over by this time. */
const SETTLED_MS = 2350;

interface Point {
  readonly x: number;
  readonly y: number;
}

const scene = (pieces: Piece[]) => visualOf('scene', { pieces });
const fire = (id: string, place: Piece['place']): Piece => ({
  id,
  kind: 'emoji',
  value: '🔥',
  place,
});
const thousand = (id: string, place: Piece['place']): Piece => ({
  id,
  kind: 'number',
  value: '1,000',
  place,
});

const inside = (box: Box, p: Point) =>
  p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;

/** Every point of an absolute M/L path, and points along each straight segment. */
function pathPoints(d: string): Point[] {
  const out: Point[] = [];
  let last: Point | undefined;
  for (const [, command, x, y] of d.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/gu)) {
    const p = { x: Number(x), y: Number(y) };
    if (command === 'L' && last !== undefined) {
      const from = last;
      for (let k = 1; k < 40; k += 1) {
        out.push({ x: from.x + ((p.x - from.x) * k) / 40, y: from.y + ((p.y - from.y) * k) / 40 });
      }
    }
    out.push(p);
    last = p;
  }
  return out;
}

const textBoxes = (list: DisplayList): Box[] =>
  ofKind(list, 'text').map((item) => itemBox(item, 1.25) as Box);

describe('scene: a connector with no room between its pieces', () => {
  const crowded = (kind: 'arrow' | 'line'): Piece[] => [
    thousand('a', 'left'),
    thousand('b', 'center'),
    fire('c', 'right'),
    { kind, from: 'a', to: 'b' },
  ];

  for (const canvas of ['9:16', '1:1'] as Canvas[]) {
    for (const kind of ['arrow', 'line'] as const) {
      it(`is left out with a warning (${kind}, ${canvas})`, () => {
        const issues = validateVisual(scene(crowded(kind)), { size: canvasSize(canvas) });
        expect(issues).toEqual([
          {
            severity: 'warning',
            code: 'CONNECTOR_TOO_SHORT',
            path: 'data.pieces[3]',
            message: `Piece 3 (${kind} from "a" to "b") has no room to show between them.`,
            hint: 'Leave an empty cell between the two pieces, or place them on a diagonal.',
          },
        ]);
        expect(ofKind(frameAt(scene(crowded(kind)), SETTLED_MS, canvas), 'path')).toEqual([]);
      });
    }
  }

  it('draws normally, with no warning, when an empty cell lies between the pieces', () => {
    const pieces: Piece[] = [
      thousand('a', 'left'),
      thousand('b', 'right'),
      { kind: 'arrow', from: 'a', to: 'b' },
    ];
    expect(validateVisual(scene(pieces), { size: canvasSize('9:16') })).toEqual([]);
    expect(ofKind(frameAt(scene(pieces), SETTLED_MS), 'path')).toHaveLength(1);
  });

  it('joins two glyphs on neighbouring cells along the short side, with no warning', () => {
    for (const [canvas, to] of [
      ['9:16', 'center'],
      ['16:9', 'bottom-left'],
      ['1:1', 'center'],
    ] as const) {
      const pieces: Piece[] = [
        fire('a', 'left'),
        fire('b', to),
        { kind: 'arrow', from: 'a', to: 'b' },
      ];
      expect(validateVisual(scene(pieces), { size: canvasSize(canvas) }), canvas).toEqual([]);
      expect(ofKind(frameAt(scene(pieces), SETTLED_MS, canvas), 'path'), canvas).toHaveLength(1);
    }
  });

  const pairs: [Cell, Cell][] = [
    ['left', 'right'],
    ['top', 'center'],
    ['top-left', 'center'],
    ['left', 'top-right'],
    ['bottom-left', 'top'],
  ];
  for (const canvas of ['9:16', '16:9', '1:1'] as Canvas[]) {
    it(`keeps every point of a drawn arrow, head included, outside both pieces (${canvas})`, () => {
      for (const [from, to] of pairs) {
        const pieces: Piece[] = [
          { id: 'a', kind: 'text', value: 'Income tax', place: from },
          { id: 'b', kind: 'number', value: '₹4.5L', place: to },
          { kind: 'arrow', from: 'a', to: 'b' },
        ];
        const list = frameAt(scene(pieces), SETTLED_MS, canvas);
        const path = ofKind(list, 'path')[0];
        if (path === undefined) continue;
        const where = `${from} → ${to}`;
        for (const box of textBoxes(list)) {
          expect(
            pathPoints(path.d).some((p) => inside(box, p)),
            where,
          ).toBe(false);
        }
      }
    });
  }
});

describe('scene: a label never stretches into a cell a connector crosses', () => {
  it('finds the cells between two pieces, but not a corner diagonal neighbours only touch', () => {
    const crossed = (from: Cell, to: Cell) => {
      const pieces: Piece[] = [
        fire('a', from),
        fire('b', to),
        { kind: 'line', from: 'a', to: 'b' },
      ];
      const cells = new Map<number, Cell>([
        [0, from],
        [1, to],
      ]);
      return [...crossedCells(pieces, cells)].sort();
    };
    expect(crossed('top', 'bottom')).toEqual(['center']);
    expect(crossed('top-left', 'bottom-right')).toEqual(['center']);
    expect(crossed('top', 'left')).toEqual([]);
    expect(crossed('left', 'right')).toEqual(['center']);
  });

  const pieces: Piece[] = [
    fire('a', 'top'),
    fire('b', 'bottom'),
    { kind: 'line', from: 'a', to: 'b' },
    { id: 'c', kind: 'text', value: 'Tax', place: 'left' },
  ];

  it('reports a label that needs the crossed cell, and draws none of it', () => {
    const long = pieces.map((p) => (p.id === 'c' ? { ...p, value: 'Income tax' } : p));
    const issues = validateVisual(scene(long), { size: canvasSize('9:16') });
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['TEXT_TOO_LONG', 'data.pieces[3].value'],
    ]);
    expect(textBoxes(frameAt(scene(long), SETTLED_MS))).toEqual([]);
  });

  it('keeps the label out of the crossed centre cell, and the line clear of every label', () => {
    const list = frameAt(scene(pieces), SETTLED_MS);
    const grid = contentBox('full-screen', canvasSize('9:16'));
    const centreColumn = grid.x + grid.width / 3;
    const labels = textBoxes(list);
    expect(labels.length).toBeGreaterThan(0);
    for (const box of labels) expect(box.x + box.width).toBeLessThanOrEqual(centreColumn);
    for (const path of ofKind(list, 'path')) {
      for (const box of labels) {
        expect(pathPoints(path.d).some((p) => inside(box, p))).toBe(false);
      }
    }
  });
});

type Cell = Extract<Piece['place'], string>;
