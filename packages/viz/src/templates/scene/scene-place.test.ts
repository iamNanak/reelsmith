import { describe, expect, it } from 'vitest';
import { placePieces } from './scene-place.js';
import type { Piece } from './slots.schema.js';

const icon = (place: Piece['place'], id?: string): Piece => ({
  kind: 'icon',
  value: 'rocket',
  place,
  ...(id === undefined ? {} : { id }),
});

const codes = (pieces: readonly Piece[]) =>
  placePieces(pieces).issues.map((issue) => [issue.code, issue.path]);

describe('placePieces', () => {
  it('places pieces on the cells they name', () => {
    const { cells, issues } = placePieces([icon('left'), icon('bottom-right')]);
    expect(issues).toEqual([]);
    expect([...cells]).toEqual([
      [0, 'left'],
      [1, 'bottom-right'],
    ]);
  });

  it('follows a nextTo chain: right by default, then above', () => {
    const pieces = [
      icon('center', 'a'),
      icon({ nextTo: 'a' }, 'b'),
      icon({ nextTo: 'b', side: 'above' }, 'c'),
    ];
    const { cells, issues } = placePieces(pieces);
    expect(issues).toEqual([]);
    expect(cells.get(1)).toBe('right');
    expect(cells.get(2)).toBe('top-right');
  });

  it('resolves a nextTo that points at a later piece', () => {
    const { cells } = placePieces([icon({ nextTo: 'b', side: 'below' }, 'a'), icon('top', 'b')]);
    expect(cells.get(0)).toBe('center');
  });

  it('reports a neighbour outside the grid', () => {
    const pieces = [icon('left', 'a'), icon({ nextTo: 'a', side: 'left' }, 'b')];
    expect(codes(pieces)).toEqual([['PIECE_OFF_GRID', 'data.pieces[1].place']]);
    expect(placePieces(pieces).cells.has(1)).toBe(false);
  });

  it('reports a nextTo loop once, names its ids, and returns', () => {
    const pieces = [icon({ nextTo: 'b' }, 'a'), icon({ nextTo: 'a' }, 'b')];
    const { cells, issues } = placePieces(pieces);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'PIECE_PLACE_CYCLE',
        path: 'data.pieces[0].place',
        message: expect.stringContaining('a → b → a') as string,
      }),
    ]);
    expect(cells.size).toBe(0);
  });

  it('reports a piece placed next to itself as a loop', () => {
    expect(codes([icon({ nextTo: 'a' }, 'a')])).toEqual([
      ['PIECE_PLACE_CYCLE', 'data.pieces[0].place'],
    ]);
  });

  it('reports two pieces on one cell and names both', () => {
    const pieces = [icon('center', 'a'), icon('left', 'b'), icon({ nextTo: 'b' }, 'c')];
    const { issues } = placePieces(pieces);
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'PIECES_OVERLAP',
        path: 'data.pieces[2].place',
        message: 'Piece 2 ("c") and piece 0 ("a") both land on "center".',
        hint: 'Move one of them to a free cell. Free cells: top-left, top, top-right, right, bottom-left, bottom, bottom-right.',
      }),
    ]);
  });

  it('reports a duplicate id', () => {
    expect(codes([icon('left', 'a'), icon('right', 'a')])).toEqual([
      ['PIECE_ID_DUPLICATE', 'data.pieces[1].id'],
    ]);
  });

  it('reports a nextTo, from or to that names no piece, with the missing id', () => {
    const arrow: Piece = { kind: 'arrow', from: 'a', to: 'boss' };
    const pieces = [icon('left', 'a'), icon({ nextTo: 'ghost' }), arrow];
    const { issues } = placePieces(pieces);
    expect(issues.map((issue) => [issue.code, issue.path, issue.message])).toEqual([
      [
        'PIECE_TARGET_UNKNOWN',
        'data.pieces[1].place',
        'Piece 1 points at "ghost", but no piece has that id',
      ],
      [
        'PIECE_TARGET_UNKNOWN',
        'data.pieces[2].to',
        'Piece 2 points at "boss", but no piece has that id',
      ],
    ]);
    expect(issues[0]?.hint).toBe('Use one of: a.');
  });

  it("leaves the referring piece's own id out of the hint", () => {
    const { issues } = placePieces([icon('left', 'a'), icon({ nextTo: 'ghost' }, 'b')]);
    expect(issues.map((issue) => issue.hint)).toEqual(['Use one of: a.']);
  });

  it('reports a reference to an arrow or line, which has no cell', () => {
    const pieces: Piece[] = [
      icon('left', 'a'),
      icon('right', 'b'),
      { id: 'link', kind: 'line', from: 'a', to: 'b' },
      { kind: 'arrow', from: 'a', to: 'link' },
    ];
    expect(codes(pieces)).toEqual([['PIECE_TARGET_UNKNOWN', 'data.pieces[3].to']]);
  });

  it('never gives an arrow or line a cell', () => {
    const pieces: Piece[] = [
      icon('left', 'a'),
      icon('right', 'b'),
      { kind: 'arrow', from: 'a', to: 'b', place: 'left' },
    ];
    const { cells, issues } = placePieces(pieces);
    expect(issues).toEqual([]);
    expect(cells.has(2)).toBe(false);
  });
});
