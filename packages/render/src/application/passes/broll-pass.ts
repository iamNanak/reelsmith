import { BROLL_COVERING_LAYOUTS, type TimeRange } from '@reelsmith/schema';
import { brollMotionAt, inHold } from '../../domain/broll-motion.js';
import { BACK_TO_BACK_MS } from '../../domain/broll-schedule.js';
import type { BrollMotionValues } from '../../domain/broll-style-types.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { Surface } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { PlacedBroll } from '../broll-place.js';
import { runIndexAt } from '../../domain/broll-run.js';
import { collageDraws } from './broll-collage-draws.js';
import { brollDraws, createBrollFills, type BrollFills } from './broll-draws.js';
import type { LayerPass, PassContext } from './layer-pass.js';

export interface BrollPassInput {
  readonly surface: Surface;
  readonly placed: readonly PlacedBroll[];
  /** Decoded pictures by B-roll id: those on screen at the frame being drawn. */
  readonly art: BrollArtLookup;
  /** 'behind' draws only cutouts, under the speaker; 'front' draws every other layout. */
  readonly layer: 'behind' | 'front';
}

/** The decoded art of the B-roll on screen now (BrollArtStore, or a plain Map in tests). */
export interface BrollArtLookup {
  get(id: string): BrollArt | undefined;
}

type Layer = BrollPassInput['layer'];

/**
 * A B-roll kept at rest after its window, under the next one's entry. The schedule ends a
 * back-to-back B-roll where the next starts, with no exit; without the hold the footage would
 * show through the next one's fade-in. Windows stay as scheduled (BROLL_OVERLAP and the cover
 * ranges are unchanged); only the drawing reaches past the end.
 */
interface Held {
  readonly placed: PlacedBroll;
  readonly range: TimeRange;
  /** The next one's layer, or behind when either is a cutout, so the hold is under it. */
  readonly layer: Layer;
}

const layerOf = (p: PlacedBroll): Layer => (p.layout === 'cutout' ? 'behind' : 'front');

/** Every hold: a B-roll with no exit whose successor starts within BACK_TO_BACK_MS. */
function brollHolds(placed: readonly PlacedBroll[]): Held[] {
  return placed.flatMap((first) => {
    if (first.exitMs !== 0) return [];
    const next = placed.find((p) => {
      const gap = p.startMs - first.endMs;
      return p !== first && gap >= 0 && gap <= BACK_TO_BACK_MS;
    });
    if (next === undefined || next.entryMs <= 0) return [];
    const behind = layerOf(first) === 'behind' || layerOf(next) === 'behind';
    const range = { startMs: first.endMs, endMs: next.startMs + next.entryMs };
    return [{ placed: first, range, layer: behind ? 'behind' : 'front' }];
  });
}

/**
 * Output ms each B-roll is drawn, by id: its window, plus its back-to-back hold. The art store
 * keeps a picture exactly this long, so it is never let go under a hold.
 */
export function brollDrawRanges(placed: readonly PlacedBroll[]): Map<string, TimeRange> {
  const holds = brollHolds(placed);
  return new Map(
    placed.map((p) => {
      const held = holds.find((h) => h.placed === p)?.range.endMs ?? p.endMs;
      return [p.item.id, { startMs: p.startMs, endMs: Math.max(p.endMs, held) }];
    }),
  );
}

const within = (range: TimeRange, atMs: number) => atMs >= range.startMs && atMs < range.endMs;

/** The rest state of a transition: where the picture sits between entry and exit. */
const atRest = (p: PlacedBroll): BrollMotionValues => p.entry.to;

/**
 * The B-roll pictures of one layer (decision 0014), fixed on the canvas like the visuals. The
 * behind layer marks the frame so the speaker cut-out is drawn over the picture. Held
 * predecessors are drawn first, so they sit under the entry that replaces them.
 */
export class BrollPass implements LayerPass {
  private readonly mine: readonly PlacedBroll[];
  private readonly held: readonly Held[];
  private readonly fills: BrollFills = createBrollFills();

  constructor(private readonly input: BrollPassInput) {
    this.mine = input.placed.filter((p) => layerOf(p) === input.layer);
    this.held = brollHolds(input.placed).filter((h) => h.layer === input.layer);
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    let drawn = false;
    for (const hold of this.held) {
      if (within(hold.range, ctx.atMs)) {
        drawn = this.draw(hold.placed, atRest(hold.placed), ctx.atMs);
      }
    }
    for (const placed of this.mine) {
      const motion = brollMotionAt(placed, ctx.atMs);
      if (motion !== undefined) drawn = this.draw(placed, motion, ctx.atMs);
    }
    if (drawn && this.input.layer === 'behind') ctx.marks.drawnUnderSpeaker = true;
  }

  private draw(placed: PlacedBroll, motion: BrollMotionValues, atMs: number): true {
    const { surface } = this.input;
    const frame = { width: surface.width, height: surface.height };
    const { fills } = this;
    const { tiles } = placed;
    const draws =
      tiles === undefined
        ? brollDraws({ placed, art: this.artOf(pictureKey(placed, atMs)), motion, frame, fills })
        : collageDraws({ placed, tiles, motion, frame, fills, atMs, artOf: (k) => this.artOf(k) });
    for (const draw of draws) surface.drawImage(draw);
    return true;
  }

  private artOf(key: string): BrollArt {
    const art = this.input.art.get(key);
    // The store decodes every B-roll before its draw range (brollDrawRanges); a gap is a bug.
    if (art === undefined) throw new Error(`no picture loaded for B-roll "${key}"`);
    return art;
  }
}

const covering = (p: PlacedBroll) => BROLL_COVERING_LAYOUTS.includes(p.layout);
const onAt = (p: PlacedBroll, atMs: number) => atMs >= p.startMs && atMs < p.endMs;
const isSplit = (p: PlacedBroll) => p.layout === 'split-top' || p.layout === 'split-bottom';

/** The art key on screen at `atMs`: a run's current picture, else the item's own. */
function pictureKey(placed: PlacedBroll, atMs: number): string {
  const { run } = placed;
  if (run === undefined) return placed.item.id;
  const index = runIndexAt(run.timing, run.sources.length, atMs - placed.startMs);
  return run.sources[index] ?? placed.item.id;
}

/** Layouts that cover every pixel at rest (the sequence's white page and collage's black). */
const FILLS_FRAME: readonly string[] = ['full', 'fit', 'sequence', 'collage'];

/** An opaque full, fit, sequence or collage at rest over the whole frame (its `to` state). */
function coversAtRest(p: PlacedBroll): boolean {
  if (!FILLS_FRAME.includes(p.layout)) return false;
  const { to } = p.entry;
  return to.opacity === 1 && to.xPct === 0 && to.yPct === 0 && to.scale >= 1;
}

export interface BrollFrameContext {
  readonly hidesBackCues: boolean;
  readonly coversFrame: boolean;
  readonly split: boolean;
}

/** PassContext.broll for every frame of one render: holds are worked out once. */
export function brollContextFor(
  placed: readonly PlacedBroll[],
): (atMs: number) => BrollFrameContext {
  // A hold under an entering cutout is drawn behind the speaker, who must keep drawing over it.
  const holds = brollHolds(placed).filter((h) => coversAtRest(h.placed) && h.layer === 'front');
  return (atMs) => ({
    hidesBackCues: placed.some((p) => covering(p) && onAt(p, atMs)),
    coversFrame:
      placed.some((p) => coversAtRest(p) && inHold(p, atMs)) ||
      holds.some((h) => within(h.range, atMs)),
    split: placed.some((p) => isSplit(p) && onAt(p, atMs)),
  });
}

/** PassContext.broll for one frame. */
export function brollContextAt(placed: readonly PlacedBroll[], atMs: number): BrollFrameContext {
  return brollContextFor(placed)(atMs);
}

/** Output ms the covering layouts are on screen: back cues are hidden there. */
export function brollCoverRanges(placed: readonly PlacedBroll[]): TimeRange[] {
  return placed.filter(covering).map((p) => ({ startMs: p.startMs, endMs: p.endMs }));
}
