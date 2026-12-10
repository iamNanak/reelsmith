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
import { shownCaptionEvents } from '../domain/caption-hidden.js';
import type { CaptionDesign } from '../domain/caption-paint.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { Size } from '../domain/geometry.js';
import type { DisplayListPainter } from '../ports/display-list-painter.port.js';
import type { BundledFont, FontFace, FontProvider } from '../ports/font-provider.port.js';
import type { FrameSink, FrameSource } from '../ports/frame.port.js';
import { readBinderConfigs } from '../domain/slot-binders.js';
import type { TextFitRule } from '../domain/text-fit.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { StyleSource } from '../ports/style-source.port.js';
import type { Surface } from '../ports/surface.port.js';
import { checkBroll, hiddenCueRanges, prepareBrollPasses } from './broll-render.js';
import { captionFonts } from './caption-fonts.js';
import { loadFontFaces, requireInstalled } from './font-faces.js';
import { passIssues } from './pass-issues.js';
import { reportCues } from './report-cues.js';
import { graphicsOnlyBlocked, surfaceFor } from './graphics-only.js';
import { createPasses, type FramePasses, type PassCue } from './frame-passes.js';
import { issuesToError, prepareRender, type PreparedRender } from './prepare-render.js';
import {
  chooseCanvas,
  setUpScene,
  type RenderScene,
  type SceneDeps,
  type SceneRequest,
} from './render-scene.js';
import { layoutCaptions, loadCues, type CuePlace, type FontFiles } from './render-setup.js';
import { ABORTED, carriedError, renderTimeline, type ProgressFn } from './render-timeline.js';
import type { SplitCandidate } from './split-setup.js';
import type { ValidateBroll } from './validate-broll.js';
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
  /** Skip the speaker over its own footage; only where the surface blends that exactly. */
  readonly skipSpeakerOverOwnFootage: boolean;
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

function fitRules(slotSchema: unknown): Record<string, TextFitRule> {
  const configs = readBinderConfigs(slotSchema);
  const rules: Record<string, TextFitRule> = {};
  for (const config of configs.ok ? configs.value : []) {
    if (config.fit !== undefined) rules[config.textLayer] = config.fit;
  }
  return rules;
}

interface Drawn {
  readonly frames: number;
  readonly passes: FramePasses;
  readonly issues: readonly PlanIssue[];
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
  return ok({ ...prepared.value, captionDesign: caption.design, fitRules: rules });
}

/** Families the visuals' themes name; each must be installed before anything is drawn. */
function themeFamilies(scene: RenderScene): string[] {
  const themes = (scene.visuals?.scheduled ?? []).map((visual) => visual.theme.fonts);
  return themes.flatMap((fonts) =>
    [fonts?.display?.family, fonts?.body?.family].filter((f): f is string => f !== undefined),
  );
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

/** The passes' inputs that come from the scene: look, camera, visuals, splits (and B-roll's). */
function sceneInput(
  req: RenderRequest,
  scene: RenderScene,
  brollSplits: readonly SplitCandidate[],
) {
  const { width, height } = req.analysis.media;
  return {
    rate: req.source.frameRate,
    look: scene.look,
    camera: scene.camera,
    ...(scene.visuals === undefined ? {} : { visuals: scene.visuals }),
    // The split candidates and the source frame size the bands are cut from.
    splits: { candidates: [...scene.splits, ...brollSplits], source: { width, height } },
  };
}

interface Passes {
  readonly surface: Surface;
  readonly passes: FramePasses;
  readonly issues: readonly PlanIssue[];
}

/** Captions laid out, B-roll placed clear of them and decoded, then the passes (0014). */
async function framePasses(
  deps: RenderDeps,
  req: RenderRequest,
  context: { prepared: Job; scene: RenderScene; painter: Painter; cues: readonly PassCue[] },
): Promise<Result<Passes, EngineError>> {
  const { prepared, scene, painter } = context;
  const captions = layoutCaptions(painter, prepared, scene.look);
  const captionBox = captionBoxFor(captions.layouts, scene.look);
  const media = req.broll ?? {};
  const broll = await prepareBrollPasses(
    { decoder: deps.imageDecoder },
    { scene, prepared, captionBox, media },
  );
  if (!broll.ok) return broll;
  const { pass, splits } = broll.value;
  const surface = surfaceFor(deps, req.graphicsOnly, scene.layout.size);
  const passes = createPasses({
    surface,
    painter,
    cues: context.cues,
    captions: { ...captions, hiddenRanges: scene.captionHiddenRanges },
    maskReady: prepared.maskReady,
    skipSpeakerOverOwnFootage: deps.skipSpeakerOverOwnFootage,
    ...sceneInput(req, scene, splits),
    ...(pass === undefined ? {} : { broll: pass }),
  });
  return ok({ surface, passes, issues: [...captions.issues, ...broll.value.issues] });
}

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
  const painter = await deps.createPainter({
    fonts: bundled.value,
    size: scene.layout.size,
    ...named.value,
  });
  try {
    const cues = loadCues(painter, prepared, cuePlace(files, scene));
    if (!cues.ok) return cues;
    const made = await framePasses(deps, req, { ...context, painter, cues: cues.value.cues });
    if (!made.ok) return made;
    const { surface, passes } = made.value;
    const issues = [...cues.value.issues, ...made.value.issues];
    const run = { ...req, surface, passes, frameCount: req.source.frameCount, now: deps.now };
    const frames = await renderTimeline(run);
    return frames.ok ? ok({ frames: frames.value, passes, issues }) : frames;
  } finally {
    painter.dispose();
  }
}

interface ReportContext {
  readonly prepared: PreparedRender;
  readonly scene: RenderScene;
  readonly drawn: Drawn;
  /** validateBroll's warnings (empty without B-roll). */
  readonly brollChecks: readonly PlanIssue[];
  readonly outputPath: string;
  readonly renderMs: number;
}

function buildReport(req: RenderRequest, context: ReportContext): RenderReport {
  const { prepared, drawn } = context;
  const rate = req.source.frameRate;
  const cues = reportCues(prepared.cues, hiddenCueRanges(drawn.passes));
  return {
    version: 1,
    outputPath: context.outputPath,
    durationMs: Math.round(frameStartMs(rate, drawn.frames)),
    frameRate: rate,
    frames: drawn.frames,
    captionEvents: shownCaptionEvents(
      prepared.captionUnits,
      rate,
      context.scene.captionHiddenRanges,
    ),
    cueEvents: cues.events,
    stageMs: { render: context.renderMs },
    issues: [
      ...prepared.issues,
      ...context.scene.issues,
      ...context.brollChecks,
      ...drawn.issues,
      ...passIssues(drawn.passes),
      ...cues.issues,
    ],
  };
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
  if (req.signal?.aborted === true) return err(ABORTED);
  const blocked = graphicsOnlyBlocked(deps, req.graphicsOnly);
  if (blocked !== undefined) return err(blocked);
  const canvas = chooseCanvas(req);
  if (!canvas.ok) return canvas;
  const prepared = await prepare(deps, req);
  if (!prepared.ok) return prepared;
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
  const checks = { brollChecks: brollChecks.value };
  return ok(buildReport(req, { ...context, ...checks, outputPath: closed.value.outputPath }));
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
