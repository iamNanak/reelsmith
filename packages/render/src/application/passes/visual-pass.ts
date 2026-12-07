import type { CanvasSize } from '@reelsmith/schema';
import type { Rect } from '../../domain/geometry.js';
import type { DisplayListPainter, ImageSource } from '../../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion, Surface } from '../../ports/surface.port.js';
import type { VisualFrameFn, VisualFrameRequest } from '../../ports/visual-frames.port.js';
import type { ScheduledVisual } from '../visual-setup.js';
import type { LayerPass, PassContext } from './layer-pass.js';

export interface VisualPassInput {
  readonly surface: Surface;
  readonly painter: DisplayListPainter;
  readonly frames: VisualFrameFn;
  readonly images: ImageSource;
  readonly size: CanvasSize;
  /** The visuals this pass draws (behind the speaker, or over the speaker). */
  readonly visuals: readonly ScheduledVisual[];
  /** Where the captions sit, passed on so viz lays visuals out clear of them. */
  readonly captionBox?: Rect;
}

interface Painted {
  readonly key: string;
  readonly region: RgbaRegion | undefined;
}

/**
 * Data visuals: asks viz for each visual's display list this frame and paints it, fixed on the
 * canvas (the camera never moves graphics). An unchanged list reuses its painted region, so
 * the surface can reuse the upload too.
 */
export class VisualPass implements LayerPass {
  private readonly last = new Map<string, Painted>();
  private readonly missing = new Set<string>();

  constructor(private readonly input: VisualPassInput) {}

  /** Image refs no ImageSource knew, sorted. */
  get missingImages(): string[] {
    return [...this.missing].sort();
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    for (const item of this.input.visuals) {
      const region = this.paint(item, ctx.atMs);
      if (region !== undefined) this.input.surface.drawLayer(region);
    }
  }

  private request(item: ScheduledVisual, atMs: number): VisualFrameRequest {
    const { visual, theme, window, words, exitByMs } = item;
    const { size, captionBox } = this.input;
    const base = { visual, theme, size, atMs, window, words };
    return {
      ...base,
      ...(exitByMs === undefined ? {} : { exitByMs }),
      ...(captionBox === undefined ? {} : { captionBox }),
    };
  }

  private paint(item: ScheduledVisual, atMs: number): RgbaRegion | undefined {
    const list = this.input.frames(this.request(item, atMs));
    if (list.items.length === 0) return undefined;
    const key = JSON.stringify(list.items);
    const previous = this.last.get(item.visual.id);
    if (previous?.key === key) return previous.region;
    const painted = this.input.painter.paintDisplayList({
      list,
      theme: item.theme,
      images: this.input.images,
    });
    painted.missingImages.forEach((ref) => this.missing.add(ref));
    this.last.set(item.visual.id, { key, region: painted.region });
    return painted.region;
  }
}
