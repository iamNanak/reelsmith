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
  /**
   * The behind-speaker pass: a list viz marks `inFront` is not drawn here but kept for
   * InFrontPass, which draws it over the speaker.
   */
  readonly behindSpeaker?: boolean;
}

interface Painted {
  readonly key: string;
  readonly region: RgbaRegion | undefined;
  readonly inFront: boolean;
}

/**
 * Data visuals: asks viz for each visual's display list this frame and paints it, fixed on the
 * canvas (the camera never moves graphics). An unchanged list reuses its painted region, so
 * the surface can reuse the upload too.
 */
export class VisualPass implements LayerPass {
  private readonly last = new Map<string, Painted>();
  private readonly missing = new Set<string>();
  private readonly movedInFront = new Set<string>();
  private emptySplits = 0;
  /** Regions to draw over the speaker this frame. */
  deferred: RgbaRegion[] = [];

  constructor(private readonly input: VisualPassInput) {}

  /** Image refs no ImageSource knew, sorted. */
  get missingImages(): string[] {
    return [...this.missing].sort();
  }

  /** Split frames where no split visual drew anything, so the top half stayed black. */
  get emptySplitFrames(): number {
    return this.emptySplits;
  }

  /** Ids of behind-speaker visuals drawn in front of the speaker, sorted. */
  get inFront(): string[] {
    return [...this.movedInFront].sort();
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    this.deferred = [];
    // A behind-speaker visual has no speaker to sit behind while a split is on screen.
    if (ctx.split !== undefined && this.input.behindSpeaker === true) return;
    let splitDrawn = false;
    for (const item of this.input.visuals) {
      const drawn = this.draw(item, ctx);
      if (drawn && item.visual.layout === 'split') splitDrawn = true;
    }
    if (ctx.split !== undefined && !splitDrawn) this.emptySplits += 1;
  }

  /**
   * Paints one visual, now or deferred over the speaker; false when it drew nothing. A
   * behind-speaker visual drawn now marks the frame, so the speaker is drawn over it.
   */
  private draw(item: ScheduledVisual, ctx: PassContext): boolean {
    const painted = this.paint(item, ctx.atMs);
    if (painted?.region === undefined) return false;
    const behind = this.input.behindSpeaker === true;
    if (painted.inFront && behind) {
      this.movedInFront.add(item.visual.id);
      this.deferred.push(painted.region);
      return true;
    }
    this.input.surface.drawLayer(painted.region);
    if (behind) ctx.marks.drawnUnderSpeaker = true;
    return true;
  }

  private request(item: ScheduledVisual, atMs: number): VisualFrameRequest {
    const { visual, theme, window, words, exitByMs } = item;
    const { size, captionBox } = this.input;
    const { speakerBoxes } = item;
    const base = { visual, theme, size, atMs, window, words };
    return {
      ...base,
      ...(exitByMs === undefined ? {} : { exitByMs }),
      ...(captionBox === undefined ? {} : { captionBox }),
      ...(speakerBoxes === undefined ? {} : { speakerBoxes }),
    };
  }

  private paint(item: ScheduledVisual, atMs: number): Painted | undefined {
    const list = this.input.frames(this.request(item, atMs));
    if (list.items.length === 0) return undefined;
    const key = JSON.stringify(list.items);
    const previous = this.last.get(item.visual.id);
    if (previous?.key === key) return previous;
    const painted = this.input.painter.paintDisplayList({
      list,
      theme: item.theme,
      images: this.input.images,
    });
    painted.missingImages.forEach((ref) => this.missing.add(ref));
    const result = { key, region: painted.region, inFront: list.inFront === true };
    this.last.set(item.visual.id, result);
    return result;
  }
}

/** Draws, over the speaker, the behind-speaker visuals viz could not place clear of them. */
export class InFrontPass implements LayerPass {
  constructor(
    private readonly surface: Surface,
    private readonly behind: VisualPass,
  ) {}

  render(): void {
    for (const region of this.behind.deferred) this.surface.drawLayer(region);
  }
}
