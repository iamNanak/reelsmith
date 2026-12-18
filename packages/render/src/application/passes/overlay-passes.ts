import type { FrameRate } from '@reelsmith/schema';
import { captionAt, type CaptionState } from '../../domain/caption-frame.js';
import { captionHiddenAt, type CaptionHiddenRanges } from '../../domain/caption-hidden.js';
import type { CaptionLayout } from '../../domain/caption-layout.js';
import type { CaptionPage } from '../../domain/caption-pages.js';
import { motionKey } from '../../domain/caption-motion.js';
import { captionPaintAt, pageMarks, type CaptionLook } from '../../domain/caption-paint.js';
import { popScaleFor, type PopClock } from '../../domain/caption-pop.js';
import type { CaptionUnit } from '../../domain/caption-units.js';
import { cueAt, type ScheduledCue } from '../../domain/cue-schedule.js';
import type { CueLayer } from '../../domain/hook-cue.js';
import { minTextPx } from '../../domain/geometry.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { CueAnimation, LayerPainter } from '../../ports/layer-painter.port.js';
import type { RgbaRegion, Surface } from '../../ports/surface.port.js';
import { CaptionPills } from './caption-pills.js';
import { CaptionScrims } from './caption-scrims.js';
import type { LayerPass, PassContext } from './layer-pass.js';

/** One cue ready to draw. */
export interface PassCue {
  readonly key: string;
  readonly schedule: ScheduledCue;
  readonly animation: CueAnimation;
  /** 'back' draws behind the speaker cut-out (style cues); 'front' after it (the hook card). */
  readonly layer: CueLayer;
}

/**
 * The highest a face-circle page's text may lift: half a minimum text line below the board,
 * so it never sits on the board. Undefined without a face-circle.
 */
function textTopMinY(faceCircle: PassContext['faceCircle'], frameHeight: number) {
  if (faceCircle === undefined) return undefined;
  return faceCircle.boardBottom + Math.round(minTextPx(frameHeight) / 2);
}

/**
 * Style cues of one layer: at most one per slot group, fixed on the canvas. The back layer (the
 * Billboard word) draws before the speaker and nothing while a split screen is on (the visual
 * half covers it). The front layer (the hook card, decision 0013) draws after the visuals and
 * keeps drawing during a split: the hook wins the opening seconds.
 */
/**
 * The split's visual half, or a covering B-roll, covers where back cues draw (they are also left
 * out of cueEvents); a stage's white is the card's room, where a cue word reads as a second card;
 * a face-circle's board is the same.
 */
function backHidden(ctx: PassContext): boolean {
  const covered = ctx.split !== undefined || ctx.broll?.hidesBackCues === true;
  return covered || ctx.stage !== undefined || ctx.faceCircle !== undefined;
}

export class CuePass implements LayerPass {
  private readonly groups = new Map<string, PassCue[]>();

  constructor(
    private readonly surface: Surface,
    cues: readonly PassCue[],
    private readonly layer: CueLayer = 'back',
  ) {
    for (const cue of cues.filter((item) => item.layer === layer)) {
      const slot = cue.schedule.slot;
      this.groups.set(slot, [...(this.groups.get(slot) ?? []), cue]);
    }
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    const back = this.layer === 'back';
    if (back && backHidden(ctx)) return;
    for (const group of this.groups.values()) {
      const active = cueAt(
        group.map((cue) => cue.schedule),
        ctx.atMs,
      );
      const cue = group.find((item) => item.schedule === active?.cue);
      const region = active === undefined ? undefined : cue?.animation.paint(active.frame);
      if (region === undefined) continue;
      this.surface.drawLayer(region);
      if (back) ctx.marks.drawnUnderSpeaker = true;
    }
  }
}

export interface CaptionPassInput {
  readonly surface: Surface;
  readonly painter: LayerPainter;
  /** Pages and their layouts, index for index. */
  readonly pages: readonly CaptionPage[];
  readonly layouts: readonly CaptionLayout[];
  readonly look: CaptionLook;
  /** The output frame grid: a pop is timed from the first frame that shows its word. */
  readonly rate: FrameRate;
  /** Output ms where no caption draws (the hook card); absent or empty hides nothing. */
  readonly hiddenRanges?: CaptionHiddenRanges;
  /** A soft backing under pages whose footage is busy or bright (on unless false). */
  readonly scrim?: boolean;
  /** Output ms where a wide picture stands on white: pages there go on a dark pill. */
  readonly whiteRanges?: readonly { readonly startMs: number; readonly endMs: number }[];
}

interface Painted {
  readonly page: number;
  readonly unit: CaptionUnit | undefined;
  readonly scaleKey: number;
  /** A reveal look's drawn unit count; undefined for every other look. */
  readonly shown: number | undefined;
  /** A timed highlight's wipe or entrances (motionKey); undefined for every other look. */
  readonly motion: string | undefined;
  readonly region: RgbaRegion | undefined;
}

type Moment = CaptionState & Pick<Painted, 'scaleKey' | 'shown' | 'motion'>;

/** A reveal look's drawn unit count and a timed look's motion on this frame. */
function shownAt(look: CaptionLook, layout: CaptionLayout, at: CaptionState & PopClock) {
  const marks = pageMarks(layout, look, { unit: at.unit, popScale: 1, atMs: at.atMs });
  return { shown: marks.shown, motion: motionKey(look.highlight, marks, at) };
}

/** The frame a scrim is measured on, seen through the camera's view (if any). */
function whereOf(at: { frame: RgbaFrame; ctx: PassContext }) {
  const { view } = at.ctx;
  return view === undefined ? { frame: at.frame } : { frame: at.frame, view };
}

/**
 * Word-by-word captions, fixed on the canvas; repainted only when the lit word, its pop scale
 * or (reveal) the drawn word count changes. The scale is rounded to 1/1000 and painted at that
 * value, so a frame looks the same whether or not the previous frame was rendered first;
 * outside a pop it is exactly 1.
 */
export class CaptionPass implements LayerPass {
  private last: Painted | undefined;
  private readonly scrims: CaptionScrims | undefined;
  private readonly pills: CaptionPills;

  constructor(private readonly input: CaptionPassInput) {
    this.scrims = input.scrim === false ? undefined : new CaptionScrims(input.look);
    this.pills = new CaptionPills(input.look);
  }

  render(frame: RgbaFrame, ctx: PassContext): void {
    const { input } = this;
    const at = this.captionAt(ctx.atMs);
    if (at === undefined) return;
    const { state, layout } = at;
    const dy = this.drawBacking(state.pageIndex, layout, { frame, ctx });
    const clock = { rate: input.rate, atMs: ctx.atMs };
    const scaleKey = Math.round(popScaleFor(input.look.highlight, state.unit, clock) * 1000);
    const { shown, motion } = shownAt(input.look, layout, { ...state, ...clock });
    const { last } = this;
    const same =
      last?.page === state.pageIndex &&
      last.unit === state.unit &&
      last.scaleKey === scaleKey &&
      last.shown === shown &&
      last.motion === motion;
    const moment = { ...state, scaleKey, shown, motion };
    const painted = same ? last : this.paint(layout, moment, ctx.atMs);
    // The same region object again lets the surface reuse its upload (0006 tuned hybrid).
    if (painted.region !== undefined) input.surface.drawLayer(this.pills.lift(painted.region, dy));
  }

  /**
   * A draft range's warm frame: measures the scrim of the page on screen exactly as render
   * would on this frame (decided once per page, on its first scrim frame), and draws nothing.
   */
  warmScrim(frame: RgbaFrame, ctx: PassContext): void {
    const at = this.captionAt(ctx.atMs);
    if (at === undefined || !this.scrimOn(ctx)) return;
    this.scrims?.regionFor(at.state.pageIndex, at.layout, whereOf({ frame, ctx }));
  }

  /**
   * The scrim goes under the page unless a stage or a face-circle is on or a wide picture
   * stands on white.
   */
  private scrimOn(ctx: PassContext): boolean {
    const { stage, faceCircle, atMs } = ctx;
    const white = (this.input.whiteRanges ?? []).some((r) => r.startMs <= atMs && atMs < r.endMs);
    return stage === undefined && faceCircle === undefined && !white;
  }

  /**
   * A dark pill on white (lifted over a shrunk speaker, or above a face-circle's circle), else
   * the adaptive scrim; the lift.
   */
  private drawBacking(
    page: number,
    layout: CaptionLayout,
    at: { frame: RgbaFrame; ctx: PassContext },
  ) {
    const { stage, faceCircle } = at.ctx;
    if (this.scrimOn(at.ctx)) {
      this.drawScrim(page, layout, at);
      return 0;
    }
    const headTopY = faceCircle?.circle.y ?? stage?.headTopY;
    const dy = this.pills.liftFor(
      layout,
      headTopY,
      textTopMinY(faceCircle, this.input.look.frame.height),
    );
    const pill = this.pills.pillFor(page, layout, dy);
    if (pill !== undefined) this.input.surface.drawLayer(pill);
    return dy;
  }

  /** The page's adaptive scrim, under its text, when the footage there needs one. */
  private drawScrim(
    page: number,
    layout: CaptionLayout,
    at: { frame: RgbaFrame; ctx: PassContext },
  ) {
    const scrim = this.scrims?.regionFor(page, layout, whereOf(at));
    if (scrim !== undefined) this.input.surface.drawLayer(scrim);
  }

  /** The page and layout to draw at `atMs`; undefined when none shows or it is hidden. */
  private captionAt(atMs: number) {
    const { input } = this;
    if (captionHiddenAt(input.hiddenRanges ?? [], atMs)) return undefined;
    const state = captionAt(input.pages, atMs);
    const layout = state === undefined ? undefined : input.layouts[state.pageIndex];
    return state === undefined || layout === undefined ? undefined : { state, layout };
  }

  private paint(layout: CaptionLayout, at: Moment, atMs: number): Painted {
    const { look, painter, rate } = this.input;
    const moment = { unit: at.unit, popScale: at.scaleKey / 1000, atMs, rate };
    const region = painter.paintCaption(captionPaintAt(layout, look, moment));
    const { pageIndex: page, unit, scaleKey, shown, motion } = at;
    this.last = { page, unit, scaleKey, shown, motion, region };
    return this.last;
  }
}
