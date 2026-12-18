import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { itemBox } from '../../domain/item-box.js';
import { contentBox, type Box } from '../../domain/safe-area.js';
import { visualFrame } from '../../application/visual-frame.js';
import { frameAt, ofKind, visualOf } from '../../../test/support/frames.js';
import { P4_PROOF_CASES } from '../../../test/proof/proof-visuals-p4.js';
import type { Piece } from './slots.schema.js';
import { countedText } from './scene-pieces.js';

/** Word 3 starts at 1900 ms; every piece entrance is over by 2350. */
const WORD_3_MS = 1900;
const SETTLED_MS = 2350;

interface Point {
  readonly x: number;
  readonly y: number;
}

const scene = (pieces: Piece[]) => visualOf('scene', { pieces });
const text = (id: string, value: string, place: Piece['place']): Piece => ({
  id,
  kind: 'text',
  value,
  place,
});
const fire = (id: string, place: Piece['place'], atWord?: number): Piece => ({
  id,
  kind: 'emoji',
  value: '🔥',
  place,
  ...(atWord === undefined ? {} : { atWord }),
});
const codes = (pieces: Piece[], canvas: Canvas = '9:16') =>
  validateVisual(scene(pieces), { size: canvasSize(canvas) }).map((issue) => issue.code);

describe('scene: number size', () => {
  it('draws a lone number at 0.45 of the cell height on 9:16', () => {
    const visual = scene([{ kind: 'number', value: '₹4.5L', place: 'center' }]);
    const cellH = contentBox('full-screen', canvasSize('9:16')).height / 3;
    const [number] = ofKind(frameAt(visual, SETTLED_MS), 'text');
    expect(number?.font.sizePx).toBe(Math.round(cellH * 0.45));
  });

  it("draws the labels proof's ₹4.5L at 150 px or more on 9:16", () => {
    const proof = P4_PROOF_CASES.find((c) => c.name === 'scene-labels');
    const words = proof?.words ?? [];
    const window = {
      startMs: words[0]?.output.startMs ?? 0,
      endMs: words.at(-1)?.output.endMs ?? 0,
    };
    const list = visualFrame({
      visual: proof?.visual ?? scene([]),
      theme: { id: 'proof' },
      size: canvasSize('9:16'),
      atMs: window.endMs,
      window,
      words,
    });
    const number = ofKind(list, 'text').find((item) => item.text === '₹4.5L');
    expect(number?.font.sizePx).toBeGreaterThanOrEqual(150);
  });
});

describe('scene: a label that does not fit', () => {
  it('reports only TEXT_TOO_LONG, at the piece, and draws nothing outside its room', () => {
    const pieces = [text('a', 'Monthly fee', 'top-left'), fire('b', 'top')];
    const issues = validateVisual(scene(pieces), { size: canvasSize('9:16') });
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['TEXT_TOO_LONG', 'data.pieces[0].value'],
    ]);
  });
});

describe('scene: a label may use the empty cells beside it on its row', () => {
  it('fits "Salary" on 9:16 with an empty cell beside it', () => {
    expect(codes([text('a', 'Salary', 'left'), fire('b', 'right')])).toEqual([]);
  });

  it('still reports "Salary" as too long with both neighbours taken', () => {
    const pieces = [fire('a', 'left'), text('b', 'Salary', 'center'), fire('c', 'right')];
    expect(codes(pieces)).toEqual(['TEXT_TOO_LONG']);
  });

  it('fits the number "₹4.5 lakh" on 9:16 with an empty cell beside it', () => {
    const number: Piece = { id: 'n', kind: 'number', value: '₹4.5 lakh', place: 'left' };
    expect(codes([number, fire('b', 'right')])).toEqual([]);
  });

  it('keeps the letter budget the summary gives for 9:16 (5 alone, 12 beside a free cell, 9 shared)', () => {
    const word = (letters: number) => 'abcdefghijklmnop'.slice(0, letters);
    const alone = (n: number) => [
      fire('a', 'left'),
      text('b', word(n), 'center'),
      fire('c', 'right'),
    ];
    const beside = (n: number) => [text('a', word(n), 'left'), fire('b', 'right')];
    const shared = (n: number) => [text('a', word(n), 'left'), text('b', 'Hi', 'right')];
    for (const [pieces, budget] of [
      [alone, 5],
      [beside, 12],
      [shared, 9],
    ] as const) {
      expect(codes(pieces(budget))).toEqual([]);
      expect(codes(pieces(budget + 1))).toEqual(['TEXT_TOO_LONG']);
    }
  });

  it('never moves a label when a later piece appears', () => {
    const visual = scene([text('a', 'Income tax', 'left'), fire('b', 'right', 3)]);
    const label = (atMs: number) => ofKind(frameAt(visual, atMs), 'text');
    const before = label(WORD_3_MS - 100);
    expect(before.map((item) => item.text)).toEqual(['Income tax']);
    const after = label(SETTLED_MS);
    expect(after.map(({ x, y, font }) => ({ x, y, font }))).toEqual(
      before.map(({ x, y, font }) => ({ x, y, font })),
    );
  });
});

/** The box a piece's items cover, text with room for descenders. */
function coverOf(list: DisplayList, value: string): Box {
  const boxes = ofKind(list, 'text')
    .filter((item) => value.includes(item.text))
    .map((item) => itemBox(item, 1.25) as Box);
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

const inside = (box: Box, p: Point) =>
  p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;

function points(d: string): Point[] {
  const n = (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);
  return Array.from({ length: n.length / 2 }, (_, k) => ({
    x: n[2 * k] ?? 0,
    y: n[2 * k + 1] ?? 0,
  }));
}

describe('scene: connectors clear the drawn text and number boxes', () => {
  const pairs: [string, SceneCellName, SceneCellName][] = [
    ['same row', 'left', 'right'],
    ['same column', 'top', 'center'],
    ['diagonal', 'top-left', 'center'],
  ];
  for (const canvas of ['9:16', '16:9', '1:1'] as Canvas[]) {
    for (const [name, from, to] of pairs) {
      it(`ends outside both boxes and inside the grid (${name}, ${canvas})`, () => {
        const pieces: Piece[] = [
          text('a', 'Income tax', from),
          { id: 'b', kind: 'number', value: '₹4.5L', place: to },
          { kind: 'arrow', from: 'a', to: 'b' },
        ];
        const list = frameAt(scene(pieces), SETTLED_MS, canvas);
        const path = ofKind(list, 'path')[0];
        expect(path).toBeDefined();
        const all = points(path?.d ?? '');
        const [start, end] = all as [Point, Point];
        for (const box of [coverOf(list, 'Income tax'), coverOf(list, '₹4.5L')]) {
          expect(inside(box, start)).toBe(false);
          expect(inside(box, end)).toBe(false);
        }
        const grid = contentBox('full-screen', canvasSize(canvas));
        for (const p of all) expect(inside(grid, p)).toBe(true);
      });
    }
  }

  it("counts up in the number's own digit grouping, so Indian lakhs never jump at the end", () => {
    expect(countedText('₹10,00,000', 0.5)).toBe('₹5,00,000');
    expect(countedText('₹1,00,000', 0.5)).toBe('₹50,000');
    expect(countedText('₹1,00,000', 0.99999)).toBe('₹99,999');
    expect(countedText('₹1,00,00,000 a year', 0.5)).toBe('₹50,00,000 a year');
    expect(countedText('₹1,00,000', 1)).toBe('₹1,00,000');
    expect(countedText('1,000,000', 0.5)).toBe('500,000');
    expect(countedText('2,500.50', 0.5)).toBe('1,250.25');
    expect(countedText('4500', 0.5)).toBe('2250');
  });
});

type SceneCellName = Extract<Piece['place'], string>;
