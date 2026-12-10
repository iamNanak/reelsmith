import { BROLL_COVERING_LAYOUTS, type TimeRange } from '@reelsmith/schema';
import { brollMotionAt, inHold } from '../../domain/broll-motion.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { Surface } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { PlacedBroll } from '../broll-place.js';
import { brollDraws } from './broll-draws.js';
import type { LayerPass, PassContext } from './layer-pass.js';

export interface BrollPassInput {
  readonly surface: Surface;
  readonly placed: readonly PlacedBroll[];
  /** Decoded pictures by B-roll id. */
  readonly art: ReadonlyMap<string, BrollArt>;
  /** 'behind' draws only cutouts, under the speaker; 'front' draws every other layout. */
  readonly layer: 'behind' | 'front';
}

/**
 * The B-roll pictures of one layer (decision 0014), fixed on the canvas like the visuals. The
 * behind layer marks the frame so the speaker cut-out is drawn over the picture.
 */
export class BrollPass implements LayerPass {
  private readonly mine: readonly PlacedBroll[];

  constructor(private readonly input: BrollPassInput) {
    const behind = input.layer === 'behind';
    this.mine = input.placed.filter((p) => (p.layout === 'cutout') === behind);
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    const { surface } = this.input;
    const frame = { width: surface.width, height: surface.height };
    for (const placed of this.mine) {
      const motion = brollMotionAt(placed, ctx.atMs);
      if (motion === undefined) continue;
      const art = this.input.art.get(placed.item.id);
      // The art is loaded for every placed B-roll before the passes exist; a gap is a bug.
      if (art === undefined) throw new Error(`no picture loaded for B-roll "${placed.item.id}"`);
      for (const draw of brollDraws({ placed, art, motion, frame })) surface.drawImage(draw);
      if (this.input.layer === 'behind') ctx.marks.drawnUnderSpeaker = true;
    }
  }
}

const covering = (p: PlacedBroll) => BROLL_COVERING_LAYOUTS.includes(p.layout);
const onAt = (p: PlacedBroll, atMs: number) => atMs >= p.startMs && atMs < p.endMs;

/** An opaque full or fit picture at rest over the whole frame. */
function coversFrameAt(p: PlacedBroll, atMs: number): boolean {
  if (p.layout !== 'full' && p.layout !== 'fit') return false;
  const { to } = p.entry;
  const still = to.opacity === 1 && to.xPct === 0 && to.yPct === 0 && to.scale >= 1;
  return still && inHold(p, atMs);
}

/** PassContext.broll for one frame: whether back cues hide and the footage is covered. */
export function brollContextAt(
  placed: readonly PlacedBroll[],
  atMs: number,
): { hidesBackCues: boolean; coversFrame: boolean } {
  return {
    hidesBackCues: placed.some((p) => covering(p) && onAt(p, atMs)),
    coversFrame: placed.some((p) => coversFrameAt(p, atMs)),
  };
}

/** Output ms the covering layouts are on screen: back cues are hidden there. */
export function brollCoverRanges(placed: readonly PlacedBroll[]): TimeRange[] {
  return placed.filter(covering).map((p) => ({ startMs: p.startMs, endMs: p.endMs }));
}
