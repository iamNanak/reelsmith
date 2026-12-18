import { resolveStyleCaptionDesign } from './resolve-caption-design.js';
import {
  err,
  hasErrors,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
import { captionBoxFor } from '../domain/caption-box.js';
import type { CaptionDesign } from '../domain/caption-paint.js';
import type { Size } from '../domain/geometry.js';
import type { ClipFrames } from '../ports/clip-frames.port.js';
import type { BrollClipSource } from '../ports/broll-clip.port.js';
import type { DisplayListPainter } from '../ports/display-list-painter.port.js';
import type { BundledFont, FontFace, FontProvider } from '../ports/font-provider.port.js';
import type { FrameSink, FrameSource } from '../ports/frame.port.js';
import type { TextFitRule } from '../domain/text-fit.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { StyleSource } from '../ports/style-source.port.js';
import type { Surface } from '../ports/surface.port.js';
import { checkBroll, prepareBrollPasses } from './broll-render.js';
import { captionFonts } from './caption-fonts.js';
import { loadFontFaces, requireInstalled } from './font-faces.js';
import { buildReport, type Drawn } from './render-report.js';
import { graphicsOnlyBlocked, surfaceFor } from './graphics-only.js';
import { createPasses, type FramePasses, type PassCue } from './frame-passes.js';
import { issuesToError, prepareRender, type PreparedRender } from './prepare-render.js';
import { captionBreaks } from './smart-caption-pages.js';
import {
  chooseCanvas,
  setUpScene,
  type RenderScene,
  type SceneDeps,
  type SceneRequest,
} from './render-scene.js';
import { layoutCaptions, loadCues, type CuePlace, type FontFiles } from './render-setup.js';
import { fitRules, themeFamilies } from './render-job-parts.js';
import { drawFrames } from './render-range.js';
import { ABORTED, carriedError, type ProgressFn } from './render-timeline.js';
import type { SplitCandidate } from './split-setup.js';
import type { ValidateBroll } from './validate-broll.js';
import { setUpTransitions } from './transition-setup.js';
import { stagePasses } from './stage-passes.js';
import { emojiPassInput } from './emoji-images.js';
import { hookHeaderPart } from './hook-header-setup.js';
import type { HookHeaderDraw } from './passes/hook-header-pass.js';
import type { EmojiImages, EmojiPopSpec } from '../ports/emoji-frames.port.js';
import type { TransitionMode } from '../domain/transition-schedule.js';
import type { ValidateStyleSlots } from './validate-style-slots.js';

type Painter = LayerPainter & DisplayListPainter;

interface PainterOptions {
  readonly fonts: readonly BundledFont[];
  /** Style and library fonts under their real family names (`loadFontFaces`). */
  readonly faces?: readonly FontFace[];
  /** The output canvas, from `canvasSize()`. */
  readonly size: Size;
  /** The style's caption font (captions.json), tried before the bundled fallbacks. */
  readonly captionFont?: FontFace;
  /** The translation block's own font, tried first for the second line. */
  readonly translationFont?: FontFace;
}

export interface RenderDeps extends SceneDeps {
  readonly styles: StyleSource;
  readonly validateStyleSlots: ValidateStyleSlots;
  /** The B-roll style and file checks; built from `styles` when absent. */
  readonly validateBroll?: ValidateBroll;
  readonly fonts: FontProvider;
  readonly createPainter: (options: PainterOptions) => Promise<Painter>;
  readonly createSurface: (size: Size) => Surface;
  /** Transparent compositor for `graphicsOnly` renders; absent → those renders fail. */
  readonly createGraphicsSurface?: (size: Size) => Surface;
  /** Reads B-roll clips (video, animated GIF/WebP); a plan with one fails without it. */
  readonly brollClips?: BrollClipSource;
  /** Skip the speaker over its own footage; only where the surface blends that exactly. */
  readonly skipSpeakerOverOwnFootage: boolean;
  /** Emoji pop images (the asset store's emoji pack); absent: pops are skipped with a warning. */
  readonly emojiImages?: EmojiImages;
  readonly now: () => number;
}

export interface RenderRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Frames from encode, already at this canvas's size. */
  readonly source: FrameSource;
  readonly sink: FrameSink;
  /** Which of the plan's canvases to render; the plan's first when absent. */
  readonly canvas?: Canvas;
  /** analyze's face-track.json, for camera moves aimed at the face. */
  readonly faceTrackPath?: string;
  /** Probed facts of the plan's B-roll files, by B-roll id (decision 0014). */
  readonly broll?: BrollMediaMap;
  /**
   * Draw only the graphics (captions, cues, hook card, visuals) over transparency, for the
   * project export's overlay: no footage, and the person mask still hides what sits behind.
   */
  readonly graphicsOnly?: boolean;
  /** Cut transitions: absent or `none` keeps every cut plain; graphics-only draws flashes only. */
  readonly transitions?: TransitionMode;
  /** Emoji pops (viz's pickEmojiPops), drawn above the captions; absent draws none. */
  readonly emojis?: readonly EmojiPopSpec[];
  /**
   * Output ms of the plan's music beats, sorted; mcp sends them only for catalogue music with
   * a clear beat. Data visuals' entrances and actions land on them; absent, nothing moves.
   */
  readonly beatsMs?: readonly number[];
  /** "caption": pops sit at the end of their word's caption line; absent: above the captions. */
  readonly emojiPlacement?: 'caption';
  /** Video B-roll frames (`video` visuals); the caller opens and closes it. */
  readonly clips?: ClipFrames;
  /** Source ms where a new shot starts (analyze's shots.json): no caption page crosses one. */
  readonly shotChangesMs?: readonly number[];
  /** Draw only these output frames (ascending, unique), as the full render draws them. Absent → every frame. */
  readonly frames?: { readonly indices: readonly number[] };
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

export type RenderFn = (req: RenderRequest) => Promise<Result<RenderReport, EngineError>>;

/** The prepared render plus its caption design: the plan's checked preset and tweaks. */
interface Job extends PreparedRender {
  readonly captionDesign: CaptionDesign;
  /** Slot text layer → how it shrinks to fit (from the binders' x-reelsmith fit fields). */
  readonly fitRules: Readonly<Record<string, TextFitRule>>;
}

async function prepare(deps: RenderDeps, req: RenderRequest): Promise<Result<Job, EngineError>> {
  const issues = await deps.validateStyleSlots(req.plan, req.analysis);
  if (hasErrors(issues)) {
    return err(issuesToError(issues.filter((issue) => issue.severity === 'error')) ?? ABORTED);
  }
  const style = await deps.styles.readStyle(req.plan.style.id);
  if (!style.ok) return style;
  const prepared = prepareRender(req.plan, req.analysis, style.value);
  if (!prepared.ok) return prepared;
  const bilingual = prepared.value.translationSegments.length > 0;
  const choice = { ...req.plan.captions, bilingual };
  const caption = resolveStyleCaptionDesign(style.value, deps.captionDesign, choice);
  const rules = fitRules(style.value.slotSchema);
  const shots = req.shotChangesMs === undefined ? {} : { shotChangesMs: req.shotChangesMs };
  const breaks = captionBreaks(prepared.value.timeline, {
    cutsMs: prepared.value.captionBreaksMs,
    ...shots,
  });
  const job = { ...prepared.value, captionBreaksMs: breaks };
  return ok({ ...job, captionDesign: caption.design, fitRules: rules });
}

/** P2-9's named faces (style then library), and the caption and translation faces. */
async function namedFonts(
  deps: RenderDeps,
  files: FontFiles,
  scene: RenderScene,
): Promise<Result<Pick<PainterOptions, 'faces' | 'captionFont' | 'translationFont'>, EngineError>> {
  const named = await loadFontFaces(deps.fonts, files.style);
  if (!named.ok) return named;
  const installed = requireInstalled(named.value.families, themeFamilies(scene));
  if (!installed.ok) return installed;
  const caption = captionFonts(files, scene.look);
  if (!caption.ok) return caption;
  return ok({ faces: named.value.faces, ...caption.value });
}

/** Cues draw into the design frame on this canvas, moved by head or hook placement. */
function cuePlace(files: FontFiles, scene: RenderScene): CuePlace {
  return { files, dest: scene.layout.designDest, shifts: scene.cueShifts, hook: scene.hookPlacer };
}

function withClips(visuals: NonNullable<RenderScene['visuals']>, clips: ClipFrames | undefined) {
  return clips === undefined ? visuals : { ...visuals, clips };
}

/** The passes' inputs that come from the scene: look, camera, transitions, visuals, splits. */
function sceneInput(
  req: RenderRequest,
  scene: RenderScene,
  more: { prepared: PreparedRender; brollSplits: readonly SplitCandidate[] },
) {
  const { prepared, brollSplits } = more;
  const { width, height } = req.analysis.media;
  const transitions = setUpTransitions({
    timeline: prepared.timeline,
    rate: req.source.frameRate,
    mode: req.transitions ?? 'none',
    overlay: req.graphicsOnly === true,
  });
  return {
    ...(transitions === undefined ? {} : { transitions }),
    rate: req.source.frameRate,
    look: scene.look,
    camera: scene.camera,
    ...(scene.visuals === undefined ? {} : { visuals: withClips(scene.visuals, req.clips) }),
    // The split candidates and the source frame size the bands are cut from.
    splits: { candidates: [...scene.splits, ...brollSplits], source: { width, height } },
  };
}

interface Passes {
  readonly surface: Surface;
  readonly passes: FramePasses;
  readonly issues: readonly PlanIssue[];
  /** Closes the B-roll clip readers still open. */
  readonly closeBroll: () => Promise<void>;
}

interface PassesContext {
  readonly prepared: Job;
  readonly scene: RenderScene;
  readonly painter: Painter;
  readonly cues: readonly PassCue[];
  /** The hook's picture and number (loadCues); absent draws no header. */
  readonly hookHeader: HookHeaderDraw | undefined;
}

/** Captions laid out, B-roll placed clear of them and decoded, then the passes (0014). */
async function framePasses(
  deps: RenderDeps,
  req: RenderRequest,
  context: PassesContext,
): Promise<Result<Passes, EngineError>> {
  const { prepared, scene, painter } = context;
  const captions = layoutCaptions(painter, prepared, scene.look);
  const captionBox = captionBoxFor(captions.layouts, scene.look);
  const media = req.broll ?? {};
  const surface = surfaceFor(deps, req.graphicsOnly, scene.layout.size);
  const release = surface.release?.bind(surface);
  const broll = await prepareBrollPasses(
    { decoder: deps.imageDecoder, clips: deps.brollClips, release },
    { scene, prepared, captionBox, media, rate: req.source.frameRate, signal: req.signal },
  );
  if (!broll.ok) return broll;
  const { pass, splits, close: closeBroll } = broll.value;
  const emojis = await emojiPassInput(deps, scene.emojis, req.emojiPlacement);
  const passes = createPasses({
    surface,
    painter,
    cues: context.cues,
    captions: {
      ...captions,
      hiddenRanges: scene.captionHiddenRanges,
      whiteRanges: scene.whiteWindows,
    },
    maskReady: prepared.maskReady,
    skipSpeakerOverOwnFootage: deps.skipSpeakerOverOwnFootage,
    ...(emojis.emojis === undefined ? {} : { emojis: emojis.emojis }),
    ...sceneInput(req, scene, { prepared, brollSplits: splits }),
    ...(pass === undefined ? {} : { broll: pass }),
    ...stagePasses(deps, { plan: req.plan, prepared, scene, media }),
    ...(await hookHeaderPart(deps, context.hookHeader)),
  });
  const issues = [...captions.issues, ...broll.value.issues, ...emojis.issues];
  return ok({ surface, passes, issues, closeBroll });
}

const aborted = (req: RenderRequest): boolean => req.signal?.aborted === true;

async function draw(
  deps: RenderDeps,
  req: RenderRequest,
  context: { prepared: Job; scene: RenderScene },
): Promise<Result<Drawn, EngineError>> {
  const { prepared, scene } = context;
  const bundled = await deps.fonts.bundled();
  if (!bundled.ok) return bundled;
  const files = { bundled: bundled.value, style: await deps.fonts.styleFonts(req.plan.style.id) };
  const named = await namedFonts(deps, files, scene);
  if (!named.ok) return named;
  // A replaced draft stops here, before a painter (a full-size surface and fonts) is made.
  if (aborted(req)) return err(ABORTED);
  const painter = await deps.createPainter({
    fonts: bundled.value,
    size: scene.layout.size,
    ...named.value,
  });
  try {
    const cues = loadCues(painter, prepared, cuePlace(files, scene));
    if (!cues.ok) return cues;
    if (aborted(req)) return err(ABORTED);
    const { cues: loaded, hookHeader } = cues.value;
    const made = await framePasses(deps, req, { ...context, painter, cues: loaded, hookHeader });
    if (!made.ok) return made;
    const { surface, passes, closeBroll } = made.value;
    const issues = [...cues.value.issues, ...made.value.issues];
    const run = { ...req, surface, passes, frameCount: req.source.frameCount, now: deps.now };
    const frames = await drawFrames(run, req.frames).finally(closeBroll);
    return frames.ok ? ok({ frames: frames.value, passes, issues }) : frames;
  } finally {
    painter.dispose();
  }
}

/** Encode's reframe crops for every frame, known before the first one streams. */
async function framingOf(source: FrameSource): Promise<Pick<SceneRequest, 'framing'>> {
  const crops = await source.crops?.();
  return crops === undefined ? {} : { framing: { crops, rate: source.frameRate } };
}

async function run(
  deps: RenderDeps,
  req: RenderRequest,
): Promise<Result<RenderReport, EngineError>> {
  const startedAt = deps.now();
  if (aborted(req)) return err(ABORTED);
  const blocked = graphicsOnlyBlocked(deps, req.graphicsOnly);
  if (blocked !== undefined) return err(blocked);
  const canvas = chooseCanvas(req);
  if (!canvas.ok) return canvas;
  const prepared = await prepare(deps, req);
  if (!prepared.ok) return prepared;
  if (aborted(req)) return err(ABORTED);
  const brollChecks = await checkBroll(deps, { ...req, media: req.broll ?? {} });
  if (!brollChecks.ok) return brollChecks;
  const sceneDeps = { ...deps, captionDesign: prepared.value.captionDesign };
  const sceneReq = { ...req, canvas: canvas.value, ...(await framingOf(req.source)) };
  const scene = await setUpScene(sceneDeps, sceneReq, prepared.value);
  const drawn = await draw(deps, req, { prepared: prepared.value, scene });
  if (!drawn.ok) return drawn;
  const renderMs = Math.max(0, deps.now() - startedAt);
  const closed = await req.sink.close();
  if (!closed.ok) return closed;
  const context = { prepared: prepared.value, scene, drawn: drawn.value, renderMs };
  const checks = { brollChecks: brollChecks.value, outputPath: closed.value.outputPath };
  return ok(buildReport(req.source.frameRate, { ...context, ...checks }));
}

/**
 * render(): check the plan against the style, prepare everything, draw every frame into the
 * sink, then close it. On any failure before close it aborts the sink (never closes it) and
 * returns the error; a thrown bug aborts the sink too, then rethrows.
 */
export function createRenderJob(deps: RenderDeps): RenderFn {
  return async (req) => {
    // Once close() has started the sink is finished either way; aborting it then is wrong.
    const state = { closing: false };
    const sink: FrameSink = {
      write: (frame) => req.sink.write(frame),
      abort: () => req.sink.abort(),
      close: () => {
        state.closing = true;
        return req.sink.close();
      },
    };
    try {
      const result = await run(deps, { ...req, sink });
      if (!result.ok && !state.closing) await req.sink.abort();
      return result;
    } catch (cause) {
      if (!state.closing) await req.sink.abort();
      const carried = carriedError(cause);
      if (carried === undefined) throw cause;
      return err(carried);
    }
  };
}
