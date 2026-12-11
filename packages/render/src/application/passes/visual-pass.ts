import type { CanvasSize } from '@reelsmith/schema';
import { STAGE_BACKDROP_REF } from '@reelsmith/viz';
import { stageBlur } from '../../domain/stage-blur.js';
import type { Rect } from '../../domain/geometry.js';
import type { ClipFrameRequest, ClipFrames } from '../../ports/clip-frames.port.js';
import type { DisplayListPainter, ImageSource } from '../../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaImage, RgbaRegion, Surface } from '../../ports/surface.port.js';
import type { DisplayList, VisualFrameFn } from '../../ports/visual-frames.port.js';
import { visualRequest } from '../visual-request.js';
import type { ScheduledVisual } from '../visual-setup.js';
import type { LayerPass, PassContext } from './layer-pass.js';

export interface VisualPassInput {
  readonly surface: Surface;
  readonly painter: DisplayListPainter;
  readonly frames: VisualFrameFn;
  readonly images: ImageSource;
  /** Video B-roll frames; without it a clip is reported as a missing image. */
  readonly clips?: ClipFrames;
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

/** The clip frames a display list draws (image items with a `frameMs`). */
export function clipRequests(list: DisplayList): ClipFrameRequest[] {
  return list.items.flatMap((item) =>
    item.kind === 'image' && item.frameMs !== undefined
      ? [
          {
            ref: item.ref,
            frameMs: item.frameMs,
            width: Math.max(1, Math.round(item.width)),
            height: Math.max(1, Math.round(item.height)),
          },
        ]
      : [],
  );
}

/** Pictures from `images`; a list's clip refs from `clips` at the list's own frame times. */
function imagesFor(list: DisplayList, images: ImageSource, clips?: ClipFrames): ImageSource {
  const wanted = new Map(clipRequests(list).map((request) => [request.ref, request]));
  if (wanted.size === 0) return images;
  return {
    image(ref) {
      const request = wanted.get(ref);
      return request === undefined ? images.image(ref) : clips?.frame(request);
    },
  };
}

/** The stage ref resolves to `stage()`, asked only when a list draws it. */
function withStage(images: ImageSource, stage: () => RgbaImage): ImageSource {
  return { image: (ref) => (ref === STAGE_BACKDROP_REF ? stage() : images.image(ref)) };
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
  /** Each stage visual's blurred backdrop, from the footage of its first painted frame. */
  private readonly stages = new Map<string, RgbaImage>();
  /** This frame's display lists, asked for once by `clipRequests` and again by `render`. */
  private lists = { atMs: Number.NaN, byId: new Map<string, DisplayList>() };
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

  /** Ids of behind-speaker visuals drawn in front of the speaker (clear of the face), sorted. */
  get inFront(): string[] {
    return [...this.movedInFront].sort();
  }

  /** Every clip frame this pass draws at `atMs`, for ClipFrames.load before the frame paints. */
  clipRequests(atMs: number): ClipFrameRequest[] {
    return this.input.visuals.flatMap((item) => clipRequests(this.listFor(item, atMs)));
  }

  private listFor(item: ScheduledVisual, atMs: number): DisplayList {
    if (this.lists.atMs !== atMs) this.lists = { atMs, byId: new Map() };
    const cached = this.lists.byId.get(item.visual.id);
    if (cached !== undefined) return cached;
    const list = this.input.frames(visualRequest(item, atMs, this.input));
    this.lists.byId.set(item.visual.id, list);
    return list;
  }

  render(frame: RgbaFrame, ctx: PassContext): void {
    this.deferred = [];
    // A behind-speaker visual has no speaker to sit behind while a split is on screen.
    if (ctx.split !== undefined && this.input.behindSpeaker === true) return;
    let splitDrawn = false;
    for (const item of this.input.visuals) {
      const drawn = this.draw(item, ctx, frame);
      if (drawn && item.visual.layout === 'split') splitDrawn = true;
    }
    // A B-roll split (decision 0014) fills its own picture half; only a visual split counts.
    const brollSplit = ctx.broll?.split === true;
    if (ctx.split !== undefined && !splitDrawn && !brollSplit) this.emptySplits += 1;
  }

  /**
   * Paints one visual, now or deferred over the speaker; false when it drew nothing. A
   * behind-speaker visual drawn now marks the frame, so the speaker is drawn over it.
   */
  private draw(item: ScheduledVisual, ctx: PassContext, frame: RgbaFrame): boolean {
    const painted = this.paint(item, ctx.atMs, frame);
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

  private stageOf(id: string, frame: RgbaFrame): RgbaImage {
    // Frozen at the first frame: a still backdrop under the text, and one blur per visual.
    const made = this.stages.get(id) ?? stageBlur(frame);
    this.stages.set(id, made);
    return made;
  }

  private paint(item: ScheduledVisual, atMs: number, frame: RgbaFrame): Painted | undefined {
    const list = this.listFor(item, atMs);
    if (list.items.length === 0) return undefined;
    const key = JSON.stringify(list.items);
    const previous = this.last.get(item.visual.id);
    if (previous?.key === key) return previous;
    const painted = this.input.painter.paintDisplayList({
      list,
      theme: item.theme,
      images: withStage(imagesFor(list, this.input.images, this.input.clips), () =>
        this.stageOf(item.visual.id, frame),
      ),
    });
    painted.missingImages.forEach((ref) => this.missing.add(ref));
    const result = { key, region: painted.region, inFront: list.inFront === true };
    this.last.set(item.visual.id, result);
    return result;
  }
}

/** Draws, over the speaker, the behind-speaker visuals viz placed clear of the face only. */
export class InFrontPass implements LayerPass {
  constructor(
    private readonly surface: Surface,
    private readonly behind: VisualPass,
  ) {}

  render(): void {
    for (const region of this.behind.deferred) this.surface.drawLayer(region);
  }
}
