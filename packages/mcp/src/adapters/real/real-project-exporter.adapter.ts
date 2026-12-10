import { projectFiles, type ProjectCaption } from '@reelsmith/encode';
import { subtitlesFor } from '@reelsmith/render';
import {
  buildTimeline,
  canvasSize,
  engineError,
  err,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type RenderReport,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import type { RenderLook } from '../../domain/render-look.js';
import type { ProgressFn } from '../../ports/clip-analyzer.port.js';
import type {
  OverlayRequest,
  ProjectExporter,
  ProjectTimelinesRequest,
} from '../../ports/project-exporter.port.js';

interface AbortableSink {
  abort(): Promise<void>;
}

/** One emoji pop, in viz's and render's shape. */
interface EmojiPop {
  readonly word: number;
  readonly atMs: number;
  readonly emoji: string;
}

/**
 * The engine calls the overlay pass joins, typed by shape like the reel renderer's, so the
 * container passes encode's and render's own functions.
 */
export interface ProjectEngines<Source, Sink extends AbortableSink> {
  openSourceFrames(req: {
    analysis: Analysis;
    timeline: Timeline;
    maskPath?: string;
    canvas?: Canvas;
    faceTrackPath?: string;
    reframe?: NonNullable<EditPlan['reframe']>;
    signal?: AbortSignal;
  }): Result<Source, EngineError>;
  openOverlayEncoder(req: {
    analysis: Analysis;
    timeline: Timeline;
    outPath: string;
    canvas?: Canvas;
    signal?: AbortSignal;
  }): Result<Sink, EngineError>;
  render(req: {
    plan: EditPlan;
    analysis: Analysis;
    source: Source;
    sink: Sink;
    canvas?: Canvas;
    faceTrackPath?: string;
    graphicsOnly?: boolean;
    transitions?: NonNullable<RenderLook['transitions']>;
    emojis?: readonly EmojiPop[];
    onProgress?: ProgressFn;
    signal?: AbortSignal;
  }): Promise<Result<RenderReport, EngineError>>;
  /** viz's pickEmojiPops on the kept words, with the agent's overrides (as the reel had). */
  emojiPops(
    words: Timeline['words'],
    overrides: NonNullable<RenderLook['emojiOverrides']>,
  ): EmojiPop[];
  maskPath(analysis: Analysis): string | undefined;
  faceTrackPath(analysis: Analysis): string | undefined;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
}

const ABORTED = engineError('ABORTED', 'The project export was cancelled.');

/** The spoken words as subtitle cues in output time; none when the plan keeps no speech. */
function captionsOf(req: ProjectTimelinesRequest): ProjectCaption[] {
  const { frameRate, durationMs } = req.reel;
  const cues = subtitlesFor({ plan: req.plan, analysis: req.analysis, frameRate, durationMs });
  if (!cues.ok) return [];
  return cues.value.map((cue) => ({ ...cue, text: cue.lines.join(' ') }));
}

function timelines(req: ProjectTimelinesRequest) {
  const { media } = req.analysis;
  const file = req.reel.path.split(/[\\/]/).at(-1) ?? 'reel.mp4';
  return projectFiles({
    name: file.replace(/\.mp4$/, ''),
    source: media,
    rate: req.reel.frameRate,
    size: canvasSize(req.reel.canvas),
    segments: buildTimeline(req.plan, req.analysis).segments,
    ...(req.overlayPath === undefined ? {} : { overlay: { path: req.overlayPath } }),
    captions: captionsOf(req),
  });
}

/** Only the fields that have a value (exactOptionalPropertyTypes). */
function optional<T extends Record<string, unknown>>(
  fields: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

/** The reel's emoji pops and transitions; render keeps only the flashes on a graphics-only pass. */
function overlayLook(
  engines: Pick<ProjectEngines<unknown, AbortableSink>, 'emojiPops'>,
  look: RenderLook | undefined,
  timeline: Timeline,
) {
  const emojis =
    look?.emojis === 'auto' ? engines.emojiPops(timeline.words, look.emojiOverrides ?? []) : [];
  return optional({
    transitions: look?.transitions,
    emojis: emojis.length === 0 ? undefined : emojis,
  });
}

async function drawOverlay<Source, Sink extends AbortableSink>(
  engines: ProjectEngines<Source, Sink>,
  req: OverlayRequest,
): Promise<Result<{ outputPath: string }, EngineError>> {
  if (!(await engines.exists(req.analysis.media.path))) {
    const message = `The clip ${req.analysis.media.path} is gone.`;
    return err(engineError('CLIP_NOT_FOUND', message, 'Put the clip back where it was.'));
  }
  const timeline = buildTimeline(req.plan, req.analysis);
  const faceTrackPath = engines.faceTrackPath(req.analysis);
  const shared = { analysis: req.analysis, timeline, canvas: req.canvas };
  const signal = optional({ signal: req.signal });
  const source = engines.openSourceFrames({
    ...shared,
    ...optional({
      maskPath: engines.maskPath(req.analysis),
      faceTrackPath,
      reframe: req.plan.reframe,
    }),
    ...signal,
  });
  if (!source.ok) return source;
  const sink = engines.openOverlayEncoder({ ...shared, outPath: req.outPath, ...signal });
  if (!sink.ok) return sink;
  const drawn = await engines.render({
    plan: req.plan,
    analysis: req.analysis,
    source: source.value,
    sink: sink.value,
    canvas: req.canvas,
    graphicsOnly: true,
    ...overlayLook(engines, req.look, timeline),
    ...optional({ faceTrackPath, onProgress: req.onProgress, signal: req.signal }),
  });
  return drawn.ok ? { ok: true, value: { outputPath: drawn.value.outputPath } } : drawn;
}

/** ProjectExporter on encode's editor timelines and render's graphics-only pass. */
export function createRealProjectExporter<Source, Sink extends AbortableSink>(
  engines: ProjectEngines<Source, Sink>,
): ProjectExporter {
  return {
    timelines,
    renderOverlay: async (req) => {
      const result = await drawOverlay(engines, req);
      if (result.ok) return result;
      await engines.remove(`${req.outPath}.part`);
      return req.signal?.aborted === true ? err(ABORTED) : result;
    },
  };
}
