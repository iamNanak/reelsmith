import { coverSource } from '../../domain/broll-layout.js';
import type { BrollMotionValues } from '../../domain/broll-style-types.js';
import { activeTileAt, collageMotionAt } from '../../domain/collage-layout.js';
import type { Rect, Size } from '../../domain/geometry.js';
import type { ImageDraw } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { CollageTiles } from '../broll-collage.js';
import type { PlacedBroll } from '../broll-place.js';
import type { BrollFills } from './broll-draws.js';

export interface CollageDrawInput {
  readonly placed: PlacedBroll;
  readonly tiles: CollageTiles;
  /** The item's own transition: its opacity multiplies every tile's. */
  readonly motion: BrollMotionValues;
  readonly frame: Size;
  readonly fills: BrollFills;
  readonly atMs: number;
  /** The decoded art under one key; throws for a key the store has not loaded (a bug). */
  readonly artOf: (key: string) => BrollArt;
}

/** `box` scaled about its centre. */
function scaledAbout(box: Rect, scale: number): Rect {
  const width = box.width * scale;
  const height = box.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}

interface TileDraw {
  readonly input: CollageDrawInput;
  readonly k: number;
  readonly outlined: boolean;
}

/**
 * One tile: its picture or clip frame cover-cropped to its cell (around the item's focus), grown
 * in from the centre, clipped to it. A clip frame is drawn through one upload keyed by its art key.
 */
function tileDraw({ input, k, outlined }: TileDraw): ImageDraw | undefined {
  const { placed, tiles } = input;
  const cell = tiles.cells[k];
  const key = tiles.sources[k];
  if (cell === undefined || key === undefined) return undefined;
  // Before its appear time a tile is not drawn and its art (a clip's range) has not started:
  // the same sum as the art range start (collageArt), so the two never disagree by a rounding.
  if (input.atMs <= placed.startMs + cell.appearMs) return undefined;
  const look = collageMotionAt(cell, input.atMs - placed.startMs);
  const opacity = look.opacity * input.motion.opacity;
  if (opacity <= 0) return undefined;
  const art = input.artOf(key);
  const { image } = art.picture;
  return {
    image,
    src: coverSource(image, cell.box, placed.item.focus),
    dest: scaledAbout(cell.box, look.scale),
    opacity,
    clip: cell.box,
    ...(placed.radiusPx === undefined ? {} : { radiusPx: placed.radiusPx }),
    ...(outlined && placed.border !== undefined ? { border: placed.border } : {}),
    ...(art.clip === true ? { reuseKey: key } : {}),
  };
}

/**
 * The compositor calls for one collage on one frame (ADR 0019): black over the frame, then each
 * tile that has started to appear, the outlined one framed in the card colour.
 */
export function collageDraws(input: CollageDrawInput): ImageDraw[] {
  const { tiles, motion, frame } = input;
  const dest = { x: 0, y: 0, width: frame.width, height: frame.height };
  const draws: ImageDraw[] = [{ image: input.fills.black, dest, opacity: motion.opacity }];
  const active = activeTileAt(tiles.cells, tiles.holdMs, input.atMs - input.placed.startMs);
  for (let k = 0; k < tiles.cells.length; k++) {
    const draw = tileDraw({ input, k, outlined: k === active });
    if (draw !== undefined) draws.push(draw);
  }
  return draws;
}
