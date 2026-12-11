import {
  buildTimeline,
  engineError,
  err,
  ok,
  type Analysis,
  type Canvas,
  type EngineError,
  type FrameRate,
  type Result,
  type Sfx,
  type Timeline,
} from '@reelsmith/schema';
import { draftFrames, framesProblem, type DraftFrames } from '../../domain/draft-window.js';
import type { VoiceRequest } from '../../domain/render-options.js';
import type { BrollMediaMap } from '../../ports/broll-probe.port.js';
import type {
  DraftAudio,
  DraftAudioRequest,
  DraftRenderer,
  DraftScale,
  DraftVideo,
  DraftVideoRequest,
} from '../../ports/draft-renderer.port.js';
import { brollEncoderSfx, brollRenderMedia } from './real-reel-broll.js';
import type { ResolvedMusic } from './real-reel-encoder.js';
import type { AbortableSink, ReelEngines } from './real-reel-engines.js';
import {
  ABORTED,
  lookOptions,
  openSource,
  preflight,
  resolveMusic,
  withAssetHint,
  withOptional,
} from './real-reel-parts.js';

/** encode's audio master, by shape. */
interface AudioMaster {
  readonly outputPath: string;
  readonly mime: string;
  readonly primingSamples: number;
  readonly sampleRate: number;
}

/**
 * The reel engines without the reel encoder, plus encode's draft encoder and audio master
 * (request shapes declared here, as ReelEngines does, so tsc checks encode's own functions).
 */
export interface DraftEngines<Source, Sink extends AbortableSink> extends Omit<
  ReelEngines<Source, Sink>,
  'openReelEncoder'
> {
  openDraftEncoder(req: {
    outPath: string;
    canvas?: Canvas;
    rate: FrameRate;
    frameCount: number;
    scale: DraftScale;
    signal?: AbortSignal;
  }): Promise<Result<Sink, EngineError>>;
  renderReelAudio(req: {
    analysis: Analysis;
    timeline: Timeline;
    outPath: string;
    music?: ResolvedMusic;
    sfx?: readonly Sfx[];
    voice?: VoiceRequest;
    signal?: AbortSignal;
  }): Promise<Result<AudioMaster, EngineError>>;
}

/** The draft needs the source's frame grid to pick the window's frames. */
interface GridSource {
  readonly frameCount: number;
  readonly frameRate: FrameRate;
}

type DraftSink = AbortableSink & { readonly mime: string };

/**
 * DraftRenderer on the real engine: the same preflight, B-roll probe, timeline, source frames,
 * look and render as the reel, but render draws only the window's frames into encode's draft
 * encoder. On any failure the sink is aborted and `<outPath>.part` removed; a cancel is ABORTED.
 */
export function createRealDraftRenderer<Source extends GridSource, Sink extends DraftSink>(
  engines: DraftEngines<Source, Sink>,
): DraftRenderer {
  return {
    video: async (req) => {
      const result = await draftVideo(engines, req);
      if (result.ok) return result;
      await engines.remove(`${req.outPath}.part`);
      return failed(req, result.error);
    },
    audio: async (req) => {
      const result = await draftAudio(engines, req);
      return result.ok ? result : failed(req, result.error);
    },
  };
}

function failed(req: { signal?: AbortSignal }, error: EngineError): Result<never, EngineError> {
  return err(req.signal?.aborted === true ? ABORTED : withAssetHint(error));
}

/** A draft has no report to show, so encode's source warnings are not kept. */
function ignoreWarning(): void {
  // Nothing: the full render reports these.
}

async function draftVideo<Source extends GridSource, Sink extends DraftSink>(
  engines: DraftEngines<Source, Sink>,
  req: DraftVideoRequest,
): Promise<Result<DraftVideo, EngineError>> {
  const checked = await preflight(engines, req);
  if (!checked.ok) return checked;
  const broll = await brollRenderMedia(engines, req);
  if (!broll.ok) return broll;
  const timeline = buildTimeline(req.plan, req.analysis);
  const shape = withOptional({ canvas: req.canvas ?? req.plan.canvases[0] });
  const opened = openWindow(engines, { req, timeline, shape });
  if (!opened.ok) return opened;
  const { source, window } = opened.value;
  const sink = await engines.openDraftEncoder({
    outPath: req.outPath,
    ...shape,
    rate: window.fps,
    frameCount: window.indices.length,
    scale: req.scale,
    ...withOptional({ signal: req.signal }),
  });
  if (!sink.ok) return sink;
  const look = lookOptions(engines, req.look, timeline);
  const run = { req: { ...req, ...shape }, source, sink: sink.value, look, window, ...broll.value };
  const drawn = await drawWindow(engines, run);
  if (!drawn.ok) return drawn;
  const { indices, fps, startMs, endMs } = window;
  const firstFrame = indices[0] ?? 0;
  return ok({ firstFrame, frameCount: indices.length, fps, startMs, endMs, mime: sink.value.mime });
}

/** The source frames and the window's frames on their grid, checked before render sees them. */
function openWindow<Source extends GridSource, Sink extends DraftSink>(
  engines: DraftEngines<Source, Sink>,
  open: { req: DraftVideoRequest; timeline: Timeline; shape: { canvas?: Canvas } },
): Result<{ source: Source; window: DraftFrames }, EngineError> {
  const { req } = open;
  const source = openSource(engines, { ...open, onWarning: ignoreWarning });
  if (!source.ok) return source;
  const { frameCount, frameRate } = source.value;
  const window = draftFrames({ ...req, frameCount, rate: frameRate });
  if (!window.ok) return window;
  const problem = framesProblem(window.value.indices, frameCount);
  if (problem !== undefined) {
    return err(engineError('INTERNAL', `The draft window's frames are wrong: ${problem}.`));
  }
  return ok({ source: source.value, window: window.value });
}

/**
 * render draws the window's frames; it aborts the sink itself on failure, and this also covers
 * a thrown bug. The report is dropped: its counters (empty split frames, mask misses, emoji
 * without room, missing images...) count only the drawn frames, so they are not reel warnings.
 */
async function drawWindow<Source, Sink extends DraftSink>(
  engines: DraftEngines<Source, Sink>,
  run: {
    req: DraftVideoRequest;
    source: Source;
    sink: Sink;
    look: ReturnType<typeof lookOptions>;
    window: DraftFrames;
    broll?: BrollMediaMap;
  },
): Promise<Result<void, EngineError>> {
  const { req, source, sink } = run;
  try {
    const result = await engines.render({
      plan: req.plan,
      analysis: req.analysis,
      source,
      sink,
      ...(run.broll === undefined ? {} : { broll: run.broll }),
      ...withOptional({ canvas: req.canvas, faceTrackPath: engines.faceTrackPath(req.analysis) }),
      ...run.look,
      frames: { indices: run.window.indices },
      ...withOptional({ signal: req.signal }),
    });
    if (result.ok) return ok(undefined);
    await sink.abort();
    return result;
  } catch (error) {
    await sink.abort();
    throw error;
  }
}

/** The reel's whole audio, mixed and levelled exactly as the reel encoder would. */
async function draftAudio<Source, Sink extends DraftSink>(
  engines: DraftEngines<Source, Sink>,
  req: DraftAudioRequest,
): Promise<Result<DraftAudio, EngineError>> {
  if (req.signal?.aborted === true) return err(ABORTED);
  const music = resolveMusic(engines, req.plan.audio.music);
  if (!music.ok) return music;
  const timeline = buildTimeline(req.plan, req.analysis);
  const sfx = await brollEncoderSfx(engines, req);
  if (!sfx.ok) return sfx;
  const master = await engines.renderReelAudio({
    analysis: req.analysis,
    timeline,
    outPath: req.outPath,
    ...withOptional({ music: music.value, sfx: sfx.value, voice: req.voice, signal: req.signal }),
  });
  if (!master.ok) return master;
  const { mime, primingSamples, sampleRate } = master.value;
  return ok({ mime, primingSec: primingSamples / sampleRate });
}
