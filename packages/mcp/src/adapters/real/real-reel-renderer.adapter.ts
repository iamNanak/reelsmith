import {
  buildTimeline,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import type { ReelRenderer, RenderRequest } from '../../ports/reel-renderer.port.js';
import type { BrollMediaMap } from '../../ports/broll-probe.port.js';
import { brollRenderMedia } from './real-reel-broll.js';
import type { AbortableSink, ReelEngines } from './real-reel-engines.js';
import { openEncoder, type SourceWarning } from './real-reel-encoder.js';
import {
  ABORTED,
  lookOptions,
  openSource,
  optional,
  preflight,
  resolveMusic,
  withAssetHint,
  withOptional,
} from './real-reel-parts.js';

export type { AbortableSink, EmojiPop, ReelEngines } from './real-reel-engines.js';

/**
 * ReelRenderer on the real engine: plan → timeline → encode's source frames (person mask,
 * colour grade, canvas size) → render draws every frame (captions, cues, camera moves aimed by
 * the face track, data visuals) into encode's reel encoder (cut audio plus sound effects) →
 * verified MP4. Encode's warnings (MASK_*, SFX_*, REFRAME_*) join the report's issues. On any failure the
 * sink is aborted and `<outPath>.part` removed; a cancel always comes back as ABORTED.
 */
export function createRealReelRenderer<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
): ReelRenderer {
  return {
    render: async (req) => {
      const result = await renderReel(engines, req);
      if (result.ok) {
        return result;
      }
      await engines.remove(`${req.outPath}.part`);
      return req.signal?.aborted === true ? err(ABORTED) : err(withAssetHint(result.error));
    },
  };
}

async function renderReel<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
  req: RenderRequest,
): Promise<Result<RenderReport, EngineError>> {
  const checked = await preflight(engines, req);
  if (!checked.ok) {
    return checked;
  }
  const broll = await brollRenderMedia(engines, req);
  if (!broll.ok) return broll;
  const music = resolveMusic(engines, req.plan.audio.music);
  if (!music.ok) {
    return music;
  }
  const timeline = buildTimeline(req.plan, req.analysis);
  const warnings: SourceWarning[] = [];
  const onWarning = (warning: SourceWarning): void => {
    warnings.push(warning);
  };
  const shape = withOptional({ canvas: req.canvas ?? req.plan.canvases[0] });
  const source = openSource(engines, { req, timeline, shape, onWarning });
  if (!source.ok) {
    return source;
  }
  const sink = await openEncoder(engines, {
    req,
    timeline,
    shape,
    music: music.value,
    onWarning,
  });
  if (!sink.ok) {
    return sink;
  }
  const look = lookOptions(engines, req.look, timeline);
  const parts = { source: source.value, sink: sink.value, look, ...broll.value };
  const run = { req: { ...req, ...shape }, ...parts };
  const drawn = await drawInto(engines, run);
  return drawn.ok ? ok(withWarnings(drawn.value, warnings)) : drawn;
}

/** render aborts the sink itself on failure; this also covers a thrown bug. */
async function drawInto<Source, Sink extends AbortableSink>(
  engines: ReelEngines<Source, Sink>,
  run: {
    req: RenderRequest;
    source: Source;
    sink: Sink;
    look: ReturnType<typeof lookOptions>;
    broll?: BrollMediaMap;
  },
): Promise<Result<RenderReport, EngineError>> {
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
      ...optional(req),
    });
    if (!result.ok) {
      await sink.abort();
    }
    return result;
  } catch (error) {
    await sink.abort();
    throw error;
  }
}

function withWarnings(report: RenderReport, warnings: readonly SourceWarning[]): RenderReport {
  const issues: PlanIssue[] = warnings.map((warning) => ({
    severity: 'warning',
    code: warning.code,
    path: '',
    message: warning.message,
  }));
  return { ...report, issues: [...report.issues, ...issues] };
}
