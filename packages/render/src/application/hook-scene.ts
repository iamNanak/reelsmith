import { toOutputMs, type PlanIssue, type Timeline } from '@reelsmith/schema';
import type { SourceToFrameAt } from '../domain/camera-view.js';
import type { CaptionHiddenRanges } from '../domain/caption-hidden.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { captionBlockTop } from '../domain/caption-placement.js';
import { coverBand } from '../domain/cover-band.js';
import type { FrameLayout } from '../domain/frame-layout.js';
import { safeBox, type Rect, type Size } from '../domain/geometry.js';
import type { HookCue } from '../domain/hook-cue.js';
import { hookDesignedCentreY, hookFaceBox } from '../domain/hook-design.js';
import { placeHook, type HookPlaceInput } from '../domain/hook-position.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { readFaceSamples } from './face-track.js';
import type { PreparedCue } from './prepare-cues.js';

/**
 * The hook card's part of the scene (decision 0013, hook card plan 5.2 steps 6–9): the output
 * time where captions hide, and how far the card moves once its line count is known. The lines
 * are broken at load time with the real font (`loadCues`), so placement is handed over as a
 * function of the line count; everything else (face, caption block, safe box) is known here.
 */
export interface HookPlacer {
  /** The hook cue's key (`hook/hook`). */
  readonly key: string;
  /** The vertical move for a block of `lines` lines, in whole frame pixels, and its warnings. */
  place(lines: number): { readonly shiftPx: number; readonly issues: readonly PlanIssue[] };
}

export interface HookScene {
  /** The hook's visible output range when it hides the captions; else empty. */
  readonly captionHiddenRanges: CaptionHiddenRanges;
  /** Undefined without a hook, or when its template's line positions are unreadable. */
  readonly placer?: HookPlacer;
}

export interface HookSceneInput {
  readonly cues: readonly PreparedCue[];
  readonly timeline: Timeline;
  readonly designSize: Size;
  readonly layout: FrameLayout;
  readonly look: CaptionLook;
  /** False when the reel has no captions. */
  readonly captions: boolean;
  /**
   * True when the plan has a 9:16 canvas, whose cover feed grids crop to 1:1: `auto` then keeps
   * the card inside that band (cover-band.ts), matching plan_edit's cover check.
   */
  readonly coverCrop: boolean;
  readonly toFrame: SourceToFrameAt;
  readonly faceTracks: FaceTrackSource;
  readonly faceTrackPath?: string;
}

type HookPrepared = PreparedCue & { readonly hook: HookCue };

/** Frame pixels → design pixels (the inverse of `designDest`). */
function toDesignY(layout: FrameLayout, y: number): number {
  return (y - layout.designDest.y) / layout.designScale;
}

function toDesignRect(layout: FrameLayout, rect: Rect): Rect {
  const scale = layout.designScale;
  const x = (rect.x - layout.designDest.x) / scale;
  const { width, height } = rect;
  return { x, y: toDesignY(layout, rect.y), width: width / scale, height: height / scale };
}

/** The median head box while the hook shows, in design pixels; undefined without a face. */
async function faceBox(input: HookSceneInput, cue: HookPrepared): Promise<Rect | undefined> {
  const track = await readFaceSamples(input.faceTracks, input.faceTrackPath);
  if ('problem' in track) return undefined;
  const box = hookFaceBox({
    samples: track.samples,
    fromMs: cue.schedule.visibleFromMs,
    toMs: cue.schedule.visibleToMs,
    toOutputMs: (ms) => toOutputMs(input.timeline, ms),
    toFrame: input.toFrame,
  });
  return box === undefined ? undefined : toDesignRect(input.layout, box);
}

/** Everything placeHook needs except the line count. */
async function placeInput(
  input: HookSceneInput,
  cue: HookPrepared,
): Promise<Omit<HookPlaceInput, 'lines'> | undefined> {
  const { hook } = cue;
  const designedCentreY = hookDesignedCentreY(cue.template, hook.maxLines);
  if (designedCentreY === undefined) return undefined;
  const face = await faceBox(input, cue);
  const showsCaptions = input.captions && hook.captions === 'show';
  return {
    positions: hook.positions,
    requested: hook.position,
    maxLines: hook.maxLines,
    lineStepPx: hook.lineStepPx,
    designedCentreY,
    safeBox: safeBox(input.designSize),
    ...(input.coverCrop ? { coverBand: coverBand(input.designSize.height) } : {}),
    ...(face === undefined ? {} : { faceBox: face }),
    ...(showsCaptions ? { captionTopY: toDesignY(input.layout, captionBlockTop(input.look)) } : {}),
  };
}

function hiddenRanges(cue: HookPrepared): CaptionHiddenRanges {
  const { visibleFromMs: startMs, visibleToMs: endMs } = cue.schedule;
  return cue.hook.captions === 'hide' && endMs > startMs ? [{ startMs, endMs }] : [];
}

export async function setUpHookScene(input: HookSceneInput): Promise<HookScene> {
  const cue = input.cues.find((item): item is HookPrepared => item.hook !== undefined);
  if (cue === undefined) return { captionHiddenRanges: [] };
  const captionHiddenRanges = hiddenRanges(cue);
  const base = await placeInput(input, cue);
  if (base === undefined) return { captionHiddenRanges };
  const scale = input.layout.designScale;
  const placer: HookPlacer = {
    key: cue.key,
    place: (lines) => {
      const placed = placeHook({ ...base, lines });
      return { shiftPx: Math.round(placed.shiftPx * scale), issues: placed.issues };
    },
  };
  return { captionHiddenRanges, placer };
}
