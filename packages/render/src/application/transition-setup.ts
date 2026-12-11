import type { FrameRate, Timeline } from '@reelsmith/schema';
import { transitionPixels, zoomedView } from '../domain/transition-frame.js';
import { transitionLook } from '../domain/transition-look.js';
import {
  scheduleTransitions,
  transitionAt,
  type ScheduledTransition,
  type TransitionMode,
} from '../domain/transition-schedule.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { PassContext } from './passes/layer-pass.js';

/** A flash on the overlay track: this colour over the footage, at this opacity. */
export interface TransitionWash {
  readonly colour: readonly [number, number, number];
  readonly amount: number;
}

/** The cut transitions of one render, applied to the footage frame before any pass draws it. */
export interface TransitionRig {
  readonly schedule: readonly ScheduledTransition[];
  /** The frame and context as the passes should see them on output frame `ctx.index`. */
  apply(frame: RgbaFrame, ctx: PassContext): { frame: RgbaFrame; ctx: PassContext };
  /**
   * Overlay renders only: the flash on frame `ctx.index`, drawn as a wash under the graphics.
   * Blur, push, zoom and glitch move the footage itself, so they stay off the overlay.
   */
  readonly wash?: (ctx: PassContext) => TransitionWash | undefined;
}

export interface TransitionSetup {
  readonly timeline: Timeline;
  readonly rate: FrameRate;
  readonly mode: TransitionMode;
  /** A graphics-only render (the project export's overlay): flashes as washes, footage as is. */
  readonly overlay?: boolean;
}

/**
 * Schedules the transitions; undefined when there are none, so a render without them runs the
 * passes exactly as before. During a split screen the cut stays plain (the bands are exact).
 */
export function setUpTransitions(setup: TransitionSetup): TransitionRig | undefined {
  const schedule = scheduleTransitions({
    segments: setup.timeline.segments,
    durationMs: setup.timeline.durationMs,
    rate: setup.rate,
    mode: setup.mode,
  });
  if (schedule.length === 0) return undefined;
  if (setup.overlay === true) return overlayRig(schedule);
  return {
    schedule,
    apply(frame, ctx) {
      const active = ctx.split === undefined ? transitionAt(schedule, ctx.index) : undefined;
      if (active === undefined) return { frame, ctx };
      const look = transitionLook(active, frame);
      const data = transitionPixels(frame, look);
      const shown = data === frame.data ? frame : { ...frame, data };
      const view = look.zoom === undefined ? ctx.view : zoomedView(ctx.view, frame, look.zoom);
      return { frame: shown, ctx: { ...ctx, view } };
    },
  };
}

/** The same schedule as the reel's, but only flashes, and only as washes (no footage drawn). */
function overlayRig(schedule: readonly ScheduledTransition[]): TransitionRig {
  return {
    schedule,
    apply: (frame, ctx) => ({ frame, ctx }),
    wash: (ctx) => {
      const active = ctx.split === undefined ? transitionAt(schedule, ctx.index) : undefined;
      if (active === undefined) return undefined;
      // A flash's look does not depend on the frame size.
      const { flash } = transitionLook(active, { width: 1, height: 1 });
      return flash === undefined || flash.amount <= 0 ? undefined : flash;
    },
  };
}
