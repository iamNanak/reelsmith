import type { WordAnchor } from '@reelsmith/schema';
import { glyphSlot } from '../../domain/glyph.js';
import type { VizIssue } from '../../domain/template.js';
import { connectorCrossings } from './scene-grid.js';
import { placePieces } from './scene-place.js';
import {
  glyphRef,
  isConnector,
  type Piece,
  type SceneCell,
  type SceneData,
} from './slots.schema.js';

/** More pieces than this crowd the frame: one idea per scene. */
const MAX_PIECES = 6;
const MAX_NUMBER_LENGTH = 12;

const at = (n: number, field: string): string => `data.pieces[${String(n)}].${field}`;

function issue(code: string, path: string, text: { message: string; hint: string }): VizIssue {
  return { severity: 'error', code, path, ...text };
}

/** Why `ref` is not a glyph (glyph.ts words it, with closest icon names), or undefined. */
function glyphProblem(ref: string): string | undefined {
  const parsed = glyphSlot.safeParse(ref);
  return parsed.success ? undefined : parsed.error.issues.map((i) => i.message).join('; ');
}

/** A value with the other glyph kind's prefix names the wrong kind; else the glyph check. */
function glyphValueProblem(kind: 'icon' | 'emoji', value: string): string | undefined {
  const other = kind === 'icon' ? 'emoji' : 'icon';
  if (value.startsWith(`${other}:`)) {
    return `value has the ${other}: prefix but kind is ${kind}; set kind to ${other}`;
  }
  return glyphProblem(glyphRef(kind, value));
}

const NEEDS: Readonly<Record<'icon' | 'emoji' | 'text' | 'number', string>> = {
  icon: 'a Lucide icon name, e.g. "rocket" (find one with find_icon)',
  emoji: 'an emoji from the pack, e.g. "🔥"',
  text: '1–28 characters of text',
  number: `a number of at most ${String(MAX_NUMBER_LENGTH)} characters, e.g. "₹4.5L" or "3x"`,
};

/** What is wrong with a non-connector piece's value, or undefined when it is fine. */
function valueProblem(piece: Piece): string | undefined {
  const value = piece.value ?? '';
  const kind = piece.kind as keyof typeof NEEDS;
  if (value === '') return `A ${kind} piece needs a value: ${NEEDS[kind]}`;
  if (kind === 'icon' || kind === 'emoji') return glyphValueProblem(kind, value);
  if (kind === 'number' && (value.length > MAX_NUMBER_LENGTH || !/\d/u.test(value))) {
    return `"${value}" is not ${NEEDS.number}`;
  }
  return undefined;
}

function valueIssues(piece: Piece, n: number): VizIssue[] {
  if (isConnector(piece)) return [];
  const problem = valueProblem(piece);
  if (problem === undefined) return [];
  const hint = `Give piece ${String(n)} ${NEEDS[piece.kind as keyof typeof NEEDS]}.`;
  const message = `Piece ${String(n)}: ${problem}`;
  return [issue('PIECE_VALUE_INVALID', at(n, 'value'), { message, hint })];
}

function notAllowed(n: number, field: string, why: string): VizIssue {
  return issue('PIECE_FIELD_NOT_ALLOWED', at(n, field), {
    message: `Piece ${String(n)} is ${why}, so it takes no ${field}.`,
    hint: `Remove ${field} from piece ${String(n)}.`,
  });
}

/** An arrow or line joins two pieces: from and to, no value or place. */
function connectorFieldIssues(piece: Piece, n: number): VizIssue[] {
  const why = `an ${piece.kind === 'arrow' ? 'arrow' : 'line'} between two pieces`;
  const missing = (field: 'from' | 'to'): VizIssue[] =>
    piece[field] === undefined
      ? [
          issue('PIECE_ENDS_MISSING', at(n, field), {
            message: `Piece ${String(n)} (${piece.kind}) needs "${field}": the id of a piece on a cell.`,
            hint: `Set from and to on piece ${String(n)} to the ids of two pieces.`,
          }),
        ]
      : [];
  return [
    ...(piece.value === undefined ? [] : [notAllowed(n, 'value', why)]),
    ...(piece.place === undefined ? [] : [notAllowed(n, 'place', why)]),
    ...missing('from'),
    ...missing('to'),
  ];
}

/** Every other piece sits on a cell: place, no from or to. */
function cellFieldIssues(piece: Piece, n: number): VizIssue[] {
  const why = `${piece.kind === 'icon' ? 'an' : 'a'} ${piece.kind} on a cell`;
  const missing =
    piece.place === undefined
      ? [
          issue('PIECE_PLACE_MISSING', at(n, 'place'), {
            message: `Piece ${String(n)} (${piece.kind}) needs a place.`,
            hint: 'Set place to a cell (e.g. "center", "top-left") or { nextTo: "<id>", side? }.',
          }),
        ]
      : [];
  return [
    ...missing,
    ...(piece.from === undefined ? [] : [notAllowed(n, 'from', why)]),
    ...(piece.to === undefined ? [] : [notAllowed(n, 'to', why)]),
  ];
}

function densityIssues(pieces: readonly Piece[]): VizIssue[] {
  if (pieces.length <= MAX_PIECES) return [];
  return [
    issue('TOO_DENSE', 'data.pieces', {
      message: `A scene holds at most ${String(MAX_PIECES)} pieces; this one has ${String(pieces.length)}`,
      hint: 'Split it into two scenes or drop pieces.',
    }),
  ];
}

/** An arrow or line must not run through a piece on a cell between its two ends. */
function pathIssues(pieces: readonly Piece[], cells: ReadonlyMap<number, SceneCell>): VizIssue[] {
  const onCell = new Map([...cells].map(([n, cell]) => [cell, n]));
  return connectorCrossings(pieces, cells).flatMap(({ n, cells: crossed }) =>
    crossed.flatMap((cell) => {
      const other = onCell.get(cell);
      if (other === undefined) return [];
      const piece = pieces[n] as Piece;
      const what = `${piece.kind} from "${piece.from ?? ''}" to "${piece.to ?? ''}"`;
      return [
        issue('PIECE_ON_CONNECTOR_PATH', `data.pieces[${String(n)}]`, {
          message: `Piece ${String(n)} (${what}) runs through piece ${String(other)} at ${cell}.`,
          hint: 'Move that piece to another cell, or connect pieces that are next to each other or on a diagonal.',
        }),
      ];
    }),
  );
}

/** Scene rules beyond the slot schema: how many pieces, each piece's fields, and the grid. */
export function sceneChecks(data: SceneData): VizIssue[] {
  const { pieces } = data;
  const fieldIssues = pieces.flatMap((piece, n) => [
    ...valueIssues(piece, n),
    ...(isConnector(piece) ? connectorFieldIssues(piece, n) : cellFieldIssues(piece, n)),
  ]);
  const placement = placePieces(pieces);
  return [
    ...densityIssues(pieces),
    ...fieldIssues,
    ...placement.issues,
    ...pathIssues(pieces, placement.cells),
  ];
}

/** Each piece's word must be one of the visual's own words. */
export function sceneAnchorChecks(data: SceneData, anchor: WordAnchor): VizIssue[] {
  return data.pieces.flatMap((piece, n) => {
    const word = piece.atWord;
    if (word === undefined || (word >= anchor.startWord && word <= anchor.endWord)) return [];
    return [
      issue('PIECE_OUTSIDE_ANCHOR', at(n, 'atWord'), {
        message: `Piece ${String(n)} is on word ${String(word)}, outside this visual's words ${String(anchor.startWord)}-${String(anchor.endWord)}.`,
        hint: 'Move the piece to a word inside the anchor, or widen the anchor.',
      }),
    ];
  });
}
