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
import { captionFonts } from './caption-fonts.js';
import { loadFontFaces, requireInstalled } from './font-faces.js';
import { reportCues } from './report-cues.js';
import { fallbackIssue } from './visual-fallbacks.js';
import { createPasses, type FramePasses } from './frame-passes.js';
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
import { setUpTransitions } from './transition-setup.js';
import { emojiPassInput } from './emoji-images.js';
import type { EmojiImages, EmojiPopSpec } from '../ports/emoji-frames.port.js';
import type { TransitionMode } from '../domain/transition-schedule.js';
import type { ValidateStyleSlots } from './validate-style-slots.js';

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
  readonly fonts: FontProvider;
  readonly createPainter: (options: PainterOptions) => Promise<LayerPainter & DisplayListPainter>;
  readonly createSurface: (size: Size) => Surface;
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
  /** Cut transitions: absent or `none` keeps every cut plain (transition-schedule.ts). */
  readonly transitions?: TransitionMode;
  /** Emoji pops (viz's pickEmojiPops), drawn above the captions; absent draws none. */
  readonly emojis?: readonly EmojiPopSpec[];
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

/** The passes' inputs that come straight from the scene: look, camera, visuals and splits. */
function sceneInput(req: RenderRequest, scene: RenderScene, prepared: PreparedRender) {
  const { width, height } = req.analysis.media;
  const transitions = setUpTransitions({
    timeline: prepared.timeline,
    rate: req.source.frameRate,
    mode: req.transitions ?? 'none',
  });
  return {
    ...(transitions === undefined ? {} : { transitions }),
    rate: req.source.frameRate,
    look: scene.look,
    camera: scene.camera,
    ...(scene.visuals === undefined ? {} : { visuals: scene.visuals }),
    // The split candidates and the source frame size the bands are cut from.
    splits: { candidates: scene.splits, source: { width, height } },
  };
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
    const captions = layoutCaptions(painter, prepared, scene.look);
    const emojis = await emojiPassInput(deps, scene.emojis);
    const issues = [...cues.value.issues, ...captions.issues, ...emojis.issues];
    const surface = deps.createSurface(scene.layout.size);
    const passes = createPasses({
      surface,
      painter,
      cues: cues.value.cues,
      captions: { ...captions, hiddenRanges: scene.captionHiddenRanges },
      maskReady: prepared.maskReady,
      skipSpeakerOverOwnFootage: deps.skipSpeakerOverOwnFootage,
      ...(emojis.emojis === undefined ? {} : { emojis: emojis.emojis }),
      ...sceneInput(req, scene, prepared),
    });
    const run = { ...req, surface, passes, frameCount: req.source.frameCount, now: deps.now };
    const frames = await renderTimeline(run);
    return frames.ok ? ok({ frames: frames.value, passes, issues }) : frames;
  } finally {
    painter.dispose();
  }
}

function warning(code: string, message: string): PlanIssue {
  return { severity: 'warning', code, path: '', message };
}

function passIssues(passes: FramePasses): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const misses = passes.maskMisses;
  if (misses > 0) {
    const message = `${String(misses)} frames had no person mask, so the cue covers the speaker there.`;
    issues.push(warning('MASK_UNAVAILABLE', message));
  }
  if (passes.missingImages.length > 0) {
    const message = `Visual images not found, so they were skipped: ${passes.missingImages.join(', ')}.`;
    issues.push(warning('VISUAL_IMAGE_MISSING', message));
  }
  if (passes.emptySplitFrames > 0) {
    const message = `${String(passes.emptySplitFrames)} split-screen frames had nothing to show in the top half, so it stayed black.`;
    issues.push(warning('SPLIT_PANEL_EMPTY', message));
  }
  if (passes.visualsInFront.length > 0) {
    const message = `No room behind the speaker kept visuals ${passes.visualsInFront.join(', ')} readable, so they are drawn in front of the speaker, clear of the face.`;
    issues.push(warning('VISUAL_OVER_SPEAKER', message));
  }
  if (passes.emojiNoRoom.length > 0) {
    const message = `No spot above the captions was clear of the face, so the emoji pops on words ${passes.emojiNoRoom.join(', ')} were skipped.`;
    issues.push(warning('EMOJI_NO_ROOM', message));
  }
  const fallback = fallbackIssue(passes.visualFallbacks);
  return fallback === undefined ? issues : [...issues, fallback];
}

interface ReportContext {
  readonly prepared: PreparedRender;
  readonly scene: RenderScene;
  readonly drawn: Drawn;
  readonly outputPath: string;
  readonly renderMs: number;
}

function buildReport(req: RenderRequest, context: ReportContext): RenderReport {
  const { prepared, drawn } = context;
  const rate = req.source.frameRate;
  const cues = reportCues(prepared.cues, drawn.passes.splitRanges);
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
  const canvas = chooseCanvas(req);
  if (!canvas.ok) return canvas;
  const prepared = await prepare(deps, req);
  if (!prepared.ok) return prepared;
  const sceneDeps = { ...deps, captionDesign: prepared.value.captionDesign };
  const sceneReq = { ...req, canvas: canvas.value, ...(await framingOf(req.source)) };
  const scene = await setUpScene(sceneDeps, sceneReq, prepared.value);
  const drawn = await draw(deps, req, { prepared: prepared.value, scene });
  if (!drawn.ok) return drawn;
  const renderMs = Math.max(0, deps.now() - startedAt);
  const closed = await req.sink.close();
  if (!closed.ok) return closed;
  const context = { prepared: prepared.value, scene, drawn: drawn.value, renderMs };
  return ok(buildReport(req, { ...context, outputPath: closed.value.outputPath }));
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
