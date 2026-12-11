import type { Size } from '../domain/geometry.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import type { BlurLook, RgbaImage } from '../ports/surface.port.js';
import type { ScheduledStage } from './stage-setup.js';

/** How hard a stage backdrop is blurred and darkened, at 1080 px wide. */
export const STAGE_LOOK: BlurLook = { blurPx: 60, darken: 0.4 };

/** The look at this canvas's width. */
export function stageLook(size: Size): BlurLook {
  return { ...STAGE_LOOK, blurPx: Math.round((STAGE_LOOK.blurPx * size.width) / 1080) };
}

/** A backdrop starts blurring this long before its stage. */
const PREFETCH_MS = 1500;

export interface StageBackdrops {
  /** The blurred picture behind the stage, once ready; undefined draws the speaker's own frame. */
  get(id: string): RgbaImage | undefined;
  /** Before each frame, in order: starts backdrops due soon, waits for those on screen, lets go of done ones. */
  prepare(atMs: number): Promise<void>;
}

interface Entry {
  readonly path: string;
  readonly fromMs: number;
  untilMs: number;
  pending?: Promise<RgbaImage | undefined>;
  image?: RgbaImage | undefined;
}

interface BackdropDeps {
  readonly decoder: ImageDecoder;
  readonly images: ImageSource;
  readonly size: Size;
}

async function blurred(deps: BackdropDeps, path: string): Promise<RgbaImage | undefined> {
  const image = deps.images.image(path);
  if (image === undefined) return undefined;
  const look = stageLook(deps.size);
  const done = await deps.decoder.blurredBackdrop({ image, size: deps.size, ...look });
  // A picture that will not blur leaves the stage on the speaker's own frame.
  return done.ok ? done.value : undefined;
}

/** One blurred picture per path, shared by the stages that use it, kept only around them. */
export function createStageBackdrops(
  deps: BackdropDeps,
  stages: readonly ScheduledStage[],
  paths: ReadonlyMap<string, string>,
): StageBackdrops {
  const byPath = new Map<string, Entry>();
  for (const stage of stages) {
    const path = paths.get(stage.id);
    if (path === undefined) continue;
    const had = byPath.get(path);
    if (had === undefined) byPath.set(path, { path, ...rangeOf(stage) });
    else had.untilMs = Math.max(had.untilMs, stage.window.endMs);
  }
  return {
    get: (id) => {
      const path = paths.get(id);
      return path === undefined ? undefined : byPath.get(path)?.image;
    },
    prepare: async (atMs) => {
      for (const entry of byPath.values()) {
        if (atMs >= entry.untilMs) {
          byPath.delete(entry.path);
          continue;
        }
        if (entry.pending === undefined && atMs >= entry.fromMs - PREFETCH_MS) {
          entry.pending = blurred(deps, entry.path);
        }
        if (entry.pending !== undefined && atMs >= entry.fromMs) entry.image = await entry.pending;
      }
    },
  };
}

const rangeOf = (stage: ScheduledStage) => ({
  fromMs: stage.window.startMs,
  untilMs: stage.window.endMs,
});
