import { describe, expect, it } from 'vitest';
import { sceneAnchorChecks, sceneChecks } from './scene-checks.js';
import { SceneSlots, type Piece, type SceneData } from './slots.schema.js';

const CELLS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left'] as const;

const scene = (...pieces: Piece[]): SceneData => ({ pieces });
const at = (place: Piece['place']): Piece => ({ kind: 'text', value: 'Hi', place });
const codes = (data: SceneData) => sceneChecks(data).map((issue) => [issue.code, issue.path]);

describe('SceneSlots', () => {
  it('parses a piece with every field', () => {
    const piece = {
      id: 'me-2',
      kind: 'icon',
      value: 'user',
      atWord: 3,
      entrance: 'pop',
      place: { nextTo: 'a', side: 'below' },
    };
    expect(SceneSlots.safeParse({ title: 'Hi', pieces: [piece] }).success).toBe(true);
  });

  it('rejects unknown keys, bad ids, unknown cells and more than 12 pieces', () => {
    const bad = (pieces: unknown[]) => SceneSlots.safeParse({ pieces }).success;
    expect(bad([{ kind: 'text', value: 'a', place: 'left', size: 2 }])).toBe(false);
    expect(bad([{ id: 'Big', kind: 'text', value: 'a', place: 'left' }])).toBe(false);
    expect(bad([{ kind: 'text', value: 'a', place: 'middle' }])).toBe(false);
    expect(bad(Array.from({ length: 13 }, () => at('left')))).toBe(false);
    expect(bad([])).toBe(false);
  });
});

describe('SceneSlots: place errors list what is allowed', () => {
  const PLACE_ERROR =
    'place is one of: top-left, top, top-right, left, center, right, bottom-left, bottom, bottom-right, or { nextTo: "<id>", side?: "left"|"right"|"above"|"below" }';
  const messages = (place: unknown) => {
    const parsed = SceneSlots.safeParse({ pieces: [{ kind: 'text', value: 'a', place }] });
    return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
  };

  it('for an unknown cell, an unknown side and a misspelt nextTo', () => {
    expect(messages('middle')).toEqual([PLACE_ERROR]);
    expect(messages({ nextTo: 'a', side: 'up' })).toEqual([PLACE_ERROR]);
    expect(messages({ next: 'a' })).toEqual([PLACE_ERROR]);
  });
});

describe('sceneChecks: density', () => {
  it('accepts 6 pieces', () => {
    expect(sceneChecks(scene(...CELLS.slice(0, 6).map(at)))).toEqual([]);
  });

  it('reports 7 pieces as too dense', () => {
    const issues = sceneChecks(scene(...CELLS.map(at)));
    expect(issues).toEqual([
      {
        severity: 'error',
        code: 'TOO_DENSE',
        path: 'data.pieces',
        message: 'A scene holds at most 6 pieces; this one has 7',
        hint: 'Split it into two scenes or drop pieces.',
      },
    ]);
  });
});

describe('sceneChecks: values', () => {
  const icon = (value: string): Piece => ({ kind: 'icon', value, place: 'center' });
  const emoji = (value: string): Piece => ({ kind: 'emoji', value, place: 'center' });

  it('accepts an icon name with or without the icon: prefix', () => {
    expect(sceneChecks(scene(icon('rocket')))).toEqual([]);
    expect(sceneChecks(scene(icon('icon:rocket')))).toEqual([]);
  });

  it('rejects an unknown icon and suggests the closest names', () => {
    const [issue, ...rest] = sceneChecks(scene(icon('rocket-ship')));
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ code: 'PIECE_VALUE_INVALID', path: 'data.pieces[0].value' });
    expect(issue?.message).toMatch(/^Piece 0: no Lucide icon "rocket-ship"; closest: rocket, /u);
  });

  it('accepts an emoji with or without the emoji: prefix, and rejects one outside the pack', () => {
    expect(sceneChecks(scene(emoji('🔥')))).toEqual([]);
    expect(sceneChecks(scene(emoji('emoji:🔥')))).toEqual([]);
    expect(codes(scene(emoji('🦄')))).toEqual([['PIECE_VALUE_INVALID', 'data.pieces[0].value']]);
  });

  it('reports a glyph prefix that does not match the kind', () => {
    const [issue, ...rest] = sceneChecks(scene(emoji('icon:rocket')));
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({
      code: 'PIECE_VALUE_INVALID',
      path: 'data.pieces[0].value',
      message: 'Piece 0: value has the icon: prefix but kind is emoji; set kind to icon',
    });
    expect(sceneChecks(scene(icon('emoji:🔥')))[0]?.message).toBe(
      'Piece 0: value has the emoji: prefix but kind is icon; set kind to emoji',
    );
  });

  it('needs text to have a value and a number to have a digit within 12 characters', () => {
    const number = (value: string): Piece => ({ kind: 'number', value, place: 'center' });
    expect(codes(scene({ kind: 'text', place: 'left' }))).toEqual([
      ['PIECE_VALUE_INVALID', 'data.pieces[0].value'],
    ]);
    expect(sceneChecks(scene(number('₹4.5 lakh')))).toEqual([]);
    expect(codes(scene(number('lots')))).toEqual([['PIECE_VALUE_INVALID', 'data.pieces[0].value']]);
    expect(codes(scene(number('1234567890123')))).toEqual([
      ['PIECE_VALUE_INVALID', 'data.pieces[0].value'],
    ]);
  });

  it('needs a place on every piece that is not an arrow or line, and no from/to', () => {
    expect(codes(scene({ kind: 'text', value: 'a' }))).toEqual([
      ['PIECE_PLACE_MISSING', 'data.pieces[0].place'],
    ]);
    const pieces: Piece[] = [
      { id: 'a', kind: 'text', value: 'a', place: 'left' },
      { kind: 'text', value: 'b', place: 'right', from: 'a' },
    ];
    expect(codes(scene(...pieces))).toEqual([['PIECE_FIELD_NOT_ALLOWED', 'data.pieces[1].from']]);
  });

  it('needs from and to on an arrow or line, and no value or place', () => {
    const ends: Piece[] = [at('left'), at('right')].map((piece, n) => ({
      ...piece,
      id: n === 0 ? 'a' : 'b',
    }));
    expect(sceneChecks(scene(...ends, { kind: 'arrow', from: 'a', to: 'b' }))).toEqual([]);
    expect(codes(scene(...ends, { kind: 'line', from: 'a' }))).toEqual([
      ['PIECE_ENDS_MISSING', 'data.pieces[2].to'],
    ]);
    const extra: Piece = { kind: 'arrow', from: 'a', to: 'b', value: 'x', place: 'top' };
    expect(codes(scene(...ends, extra))).toEqual([
      ['PIECE_FIELD_NOT_ALLOWED', 'data.pieces[2].value'],
      ['PIECE_FIELD_NOT_ALLOWED', 'data.pieces[2].place'],
    ]);
  });

  it('adds the placement issues', () => {
    const pieces: Piece[] = [
      { id: 'a', kind: 'text', value: 'a', place: 'left' },
      { kind: 'text', value: 'b', place: { nextTo: 'a', side: 'left' } },
    ];
    expect(codes(scene(...pieces))).toEqual([['PIECE_OFF_GRID', 'data.pieces[1].place']]);
  });
});

describe('sceneChecks: connector paths', () => {
  const fire = (id: string, place: Piece['place']): Piece => ({
    id,
    kind: 'emoji',
    value: '🔥',
    place,
  });

  it('reports an arrow that runs through another piece', () => {
    const data = scene(fire('a', 'left'), fire('m', 'center'), fire('b', 'right'), {
      kind: 'arrow',
      from: 'a',
      to: 'b',
    });
    expect(sceneChecks(data)).toEqual([
      {
        severity: 'error',
        code: 'PIECE_ON_CONNECTOR_PATH',
        path: 'data.pieces[3]',
        message: 'Piece 3 (arrow from "a" to "b") runs through piece 1 at center.',
        hint: 'Move that piece to another cell, or connect pieces that are next to each other or on a diagonal.',
      },
    ]);
  });

  it('accepts neighbours, a path through empty cells and diagonal neighbours', () => {
    const line = (from: string, to: string): Piece => ({ kind: 'line', from, to });
    expect(sceneChecks(scene(fire('a', 'left'), fire('b', 'center'), line('a', 'b')))).toEqual([]);
    expect(sceneChecks(scene(fire('a', 'left'), fire('b', 'right'), line('a', 'b')))).toEqual([]);
    const diagonal = scene(
      fire('a', 'top'),
      fire('b', 'left'),
      fire('c', 'center'),
      line('a', 'b'),
    );
    expect(sceneChecks(diagonal)).toEqual([]);
  });
});

describe('sceneAnchorChecks', () => {
  const anchor = { startWord: 10, endWord: 20 };

  it('accepts pieces on words inside the anchor and pieces without a word', () => {
    const data = scene({ ...at('left'), atWord: 10 }, { ...at('right'), atWord: 20 }, at('top'));
    expect(sceneAnchorChecks(data, anchor)).toEqual([]);
  });

  it('reports a piece on a word outside the anchor', () => {
    const data = scene({ ...at('left'), atWord: 12 }, { ...at('right'), atWord: 21 });
    expect(sceneAnchorChecks(data, anchor)).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'PIECE_OUTSIDE_ANCHOR',
        path: 'data.pieces[1].atWord',
        message: "Piece 1 is on word 21, outside this visual's words 10-20.",
      }),
    ]);
  });
});
