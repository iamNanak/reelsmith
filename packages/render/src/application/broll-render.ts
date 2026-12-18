import {
  engineError,
  err,
  hasErrors,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type FrameRate,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
import type { BrollFitLook } from '../domain/broll-style.js';
import { scaled, type FrameLayout } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import type { BrollClipSource } from '../ports/broll-clip.port.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import type { StyleSource } from '../ports/style-source.port.js';
import type { RgbaImage } from '../ports/surface.port.js';
import type { WantedArt } from './broll-art.js';
import { createBrollArtStore } from './broll-art-store.js';
import type { CollageTiles } from './broll-collage.js';
import { placeBroll, type PlacedBroll } from './broll-place.js';
import type { FramePasses, PassInput } from './frame-passes.js';
import { brollDrawRanges } from './passes/broll-pass.js';
import { issuesToError, type PreparedRender } from './prepare-render.js';
import type { RenderScene } from './render-scene.js';
import type { SplitCandidate } from './split-setup.js';
import { createValidateBroll, type ValidateBroll } from './validate-broll.js';

/**
 * The render job's B-roll steps (decision 0014): the style and file checks before anything is
 * drawn, then, once the captions are laid out, the placement and the decoded pictures the passes
 * draw. A plan without B-roll skips all of it: no style read, no decoder call, no pass.
 */

export interface BrollPassSetup {
  /** Absent: no B-roll pass, every frame exactly as without B-roll. */
  readonly pass: PassInput['broll'];
  /** B-roll splits, merged with the split visuals' candidates. */
  readonly splits: SplitCandidate[];
  readonly issues: PlanIssue[];
  /** Closes every clip reader still open; call it once the frames are drawn or have failed. */
  readonly close: () => Promise<void>;
}

const NONE: BrollPassSetup = {
  pass: undefined,
  splits: [],
  issues: [],
  close: () => Promise.resolve(),
};

/**
 * validateBroll's warnings for the render report; its errors (a video clip) stop the render
 * before a pixel is drawn, as plan_edit would have.
 */
export async function checkBroll(
  deps: { readonly styles: StyleSource; readonly validateBroll?: ValidateBroll },
  req: { readonly plan: EditPlan; readonly analysis: Analysis; readonly media: BrollMediaMap },
): Promise<Result<PlanIssue[], EngineError>> {
  if ((req.plan.broll ?? []).length === 0) return ok([]);
  const validate = deps.validateBroll ?? createValidateBroll({ styles: deps.styles });
  const issues = await validate(req.plan, req.analysis, req.media);
  if (!hasErrors(issues)) return ok(issues);
  const errors = issues.filter((issue) => issue.severity === 'error');
  return err(issuesToError(errors) ?? engineError('BROLL_UNSUPPORTED', 'B-roll check failed.'));
}

/** A collage decodes each picture to cover its own cell. */
function tileArt(tiles: CollageTiles, range: TimeRange): WantedArt[] {
  return tiles.sources.flatMap((id, k) => {
    const cell = tiles.cells[k]?.box;
    if (cell === undefined) return [];
    return [{ id, box: { width: cell.width, height: cell.height }, mode: 'cover' as const, range }];
  });
}

/** The picture size to decode for one placed B-roll, and the fit backdrop over the frame. */
function wantedArt(
  placed: PlacedBroll,
  look: { readonly fit: BrollFitLook; readonly layout: FrameLayout; readonly range: TimeRange },
): WantedArt[] {
  const { fit, layout, range } = look;
  const box = { width: placed.box.width, height: placed.box.height };
  // A full-width picture is never cropped: it decodes like a contain.
  const mode = placed.mode === 'full-width' ? 'contain' : placed.mode;
  if (placed.run !== undefined) return placed.run.sources.map((id) => ({ id, box, mode, range }));
  if (placed.tiles !== undefined) return tileArt(placed.tiles, range);
  const { trimStartMs, focus } = placed.item;
  const base = {
    id: placed.item.id,
    box,
    mode,
    range,
    ...(trimStartMs === undefined ? {} : { trimStartMs }),
    ...(focus === undefined ? {} : { focus }),
  };
  if (placed.backdrop !== 'blur') return [base];
  const blurPx = scaled(layout, fit.blurPx);
  return [{ ...base, backdrop: { size: layout.size, blurPx, darken: fit.darken } }];
}

function noDecoder(): EngineError {
  return engineError(
    'BROLL_UNSUPPORTED',
    'This render engine has no picture decoder, so it cannot draw B-roll.',
    'This is a wiring bug: give the render job an imageDecoder.',
  );
}

export interface BrollPassDeps {
  readonly decoder: ImageDecoder | undefined;
  readonly clips?: BrollClipSource | undefined;
  /** The compositor's Surface.release: finished pictures and clips free their uploads. */
  readonly release?: ((image: RgbaImage) => void) | undefined;
}

export interface BrollPassRequest {
  readonly scene: RenderScene;
  readonly prepared: PreparedRender;
  readonly captionBox?: Rect | undefined;
  readonly media: BrollMediaMap;
  readonly rate: FrameRate;
  /** The render's abort: it closes every open clip reader. */
  readonly signal?: AbortSignal | undefined;
}

function storeDeps(deps: BrollPassDeps, decoder: ImageDecoder) {
  return {
    decoder,
    ...(deps.clips === undefined ? {} : { clips: deps.clips }),
    ...(deps.release === undefined ? {} : { release: deps.release }),
  };
}

/**
 * Lays out the scheduled B-roll once the captions are known. Pictures are decoded shortly
 * before their window and let go after it, clips read frame by frame through one reader per
 * window (BrollArtStore); the first one is readied here, before the first frame. ok(NONE)
 * when nothing is scheduled (no B-roll, or all of it lost to the hook).
 */
export async function prepareBrollPasses(
  deps: BrollPassDeps,
  req: BrollPassRequest,
): Promise<Result<BrollPassSetup, EngineError>> {
  const { scene, prepared, captionBox } = req;
  if (scene.broll.scheduled.length === 0) return ok(NONE);
  if (deps.decoder === undefined) return err(noDecoder());
  const style = prepared.brollStyle;
  const where = { layout: scene.layout, canvas: scene.canvas, style, scene: scene.broll };
  const laid = placeBroll(captionBox === undefined ? where : { ...where, captionBox });
  const ranges = brollDrawRanges(laid.placed);
  const wanted = laid.placed.flatMap((placed) => {
    const range = ranges.get(placed.item.id) ?? { startMs: placed.startMs, endMs: placed.endMs };
    return wantedArt(placed, { fit: style.fit, layout: scene.layout, range });
  });
  const { media, rate, signal } = req;
  const store = createBrollArtStore(storeDeps(deps, deps.decoder), {
    wanted,
    media,
    rate,
    ...(signal === undefined ? {} : { signal }),
  });
  if (!store.ok) return store;
  // The first picture is decoded now, so a corrupt one fails before frame 0 is written.
  const first = await store.value.prepare(Math.min(...wanted.map((w) => w.range.startMs)));
  if (!first.ok) return first;
  const art = store.value;
  return ok({
    pass: { placed: laid.placed, art, prepare: (atMs) => art.prepare(atMs) },
    splits: laid.splits,
    issues: [...scene.broll.issues, ...laid.issues],
    close: () => art.close(),
  });
}

/** Where back cues are hidden in the report: split screens, covering B-roll and face-circles. */
export function hiddenCueRanges(passes: FramePasses): TimeRange[] {
  return [...passes.splitRanges, ...passes.brollCoverRanges, ...(passes.faceCircleRanges ?? [])];
}
