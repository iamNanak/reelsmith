import type { CaptionLayout } from '../../domain/caption-layout.js';
import type { CaptionLook } from '../../domain/caption-paint.js';
import { scrimRegion, scrimTextRect } from '../../domain/caption-scrim.js';
import type { RgbaRegion } from '../../ports/surface.port.js';

/** The dark pill behind captions on white (R32 look): #1E1D1C. */
export const PILL_RGB = [0x1e, 0x1d, 0x1c] as const;

/** Space between the pill's bottom and the top of a shrunk speaker's head, in font sizes. */
const HEAD_GAP = 0.6;

/**
 * Captions over white (a stage, a wide picture): each page on a solid dark pill, and on a stage
 * lifted above the speaker's head. Pills and lifted text are cached so a still page reuses its
 * regions (the surface reuses an upload for the same object).
 */
export class CaptionPills {
  private readonly pills = new Map<string, RgbaRegion | undefined>();
  private lifted: { from: RgbaRegion; dy: number; region: RgbaRegion } | undefined;

  constructor(private readonly look: CaptionLook) {}

  /**
   * How far up the page moves to clear a head whose top is at `headTopY`; 0 for none. With
   * `textTopMinY`, the text top never goes above it (a tall page may then touch the head).
   */
  liftFor(layout: CaptionLayout, headTopY: number | undefined, textTopMinY?: number): number {
    if (headTopY === undefined) return 0;
    const text = scrimTextRect(layout, this.look);
    const dy = Math.round(headTopY - HEAD_GAP * layout.fontPx - (text.y + text.height));
    const capped = textTopMinY === undefined ? dy : Math.max(dy, textTopMinY - text.y);
    return Math.min(0, capped);
  }

  pillFor(page: number, layout: CaptionLayout, dy: number): RgbaRegion | undefined {
    const key = `${String(page)}:${String(dy)}`;
    if (this.pills.has(key)) return this.pills.get(key);
    const text = scrimTextRect(layout, this.look);
    const pill = scrimRegion({
      text: { ...text, y: text.y + dy },
      fontPx: layout.fontPx,
      frame: this.look.frame,
      alpha: 1,
      lightInk: true,
      solid: { rgb: PILL_RGB, edgePx: 2 },
    });
    this.pills.set(key, pill);
    return pill;
  }

  /** The painted page moved up by `dy` (the same object while the page and lift hold). */
  lift(region: RgbaRegion, dy: number): RgbaRegion {
    if (dy === 0) return region;
    if (this.lifted?.from === region && this.lifted.dy === dy) return this.lifted.region;
    const moved = { ...region, box: { ...region.box, y: region.box.y + dy } };
    this.lifted = { from: region, dy, region: moved };
    return moved;
  }
}
