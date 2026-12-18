import { z } from 'zod';
import { entranceSlot, titleSlot } from '../../domain/slots.js';

/** The nine cells of the scene's 3×3 grid, row by row. */
export const SCENE_CELLS = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const;

export type SceneCell = (typeof SCENE_CELLS)[number];

/** Kinds drawn between two pieces instead of on a cell. */
const CONNECTOR_KINDS = ['arrow', 'line'] as const;

/** A piece's name, so other pieces can sit next to it or point at it. */
const pieceId = z
  .string()
  .min(1)
  .max(16)
  .regex(/^[a-z0-9-]+$/u, { error: 'id uses lowercase letters, digits and "-" only' });

const sceneCell = z.enum(SCENE_CELLS, { error: `place must be one of: ${SCENE_CELLS.join(', ')}` });

/** zod reports only "Invalid input" for a failed union, so the union says what it accepts. */
const PLACE_ERROR = `place is one of: ${SCENE_CELLS.join(', ')}, or { nextTo: "<id>", side?: "left"|"right"|"above"|"below" }`;

/** Beside another piece: one cell to its left, right (default), above or below. */
const nextToPlace = z.strictObject({
  nextTo: pieceId,
  side: z.enum(['left', 'right', 'above', 'below']).optional(),
});

/**
 * One piece of the scene. icon/emoji/text/number sit on a cell (`place`) and show `value`;
 * arrow/line join two pieces (`from` → `to`). The rules between fields live in scene-checks.ts.
 */
export const PieceSlot = z.strictObject({
  id: pieceId.optional(),
  kind: z.enum(['icon', 'emoji', 'text', 'number', ...CONNECTOR_KINDS]),
  value: z.string().trim().max(28).optional(),
  /** The word the piece appears on; absent: with the visual. */
  atWord: z.number().int().nonnegative().optional(),
  entrance: entranceSlot,
  place: z.union([sceneCell, nextToPlace], { error: PLACE_ERROR }).optional(),
  from: pieceId.optional(),
  to: pieceId.optional(),
});

/** A small diagram: up to 6 pieces (more is reported as TOO_DENSE by the check). */
export const SceneSlots = z.strictObject({
  title: titleSlot,
  pieces: z.array(PieceSlot).min(1).max(12),
});

export type Piece = z.output<typeof PieceSlot>;
export type SceneData = z.output<typeof SceneSlots>;

/** True for an arrow or line: drawn between pieces, never on a cell. */
export function isConnector(piece: Piece): boolean {
  return (CONNECTOR_KINDS as readonly string[]).includes(piece.kind);
}

/** icon → `icon:<name>`, emoji → `emoji:<…>`: the agent may leave the prefix off. */
export function glyphRef(kind: 'icon' | 'emoji', value: string): string {
  const prefix = `${kind}:`;
  return value.startsWith(prefix) ? value : `${prefix}${value}`;
}
