import { detectBand, type Band } from '../domain/bar-detect.js';
import { barSampleArgs, barSampleSize, grayFrames } from '../domain/bar-sample.js';
import type { Size } from '../domain/cover-fit.js';
import {
  bandSamples,
  bandSize,
  centreFillPath,
  fillLayout,
  houseBand,
  houseLayout,
} from '../domain/fill-frame.js';
import type { SourceWarning } from '../domain/source-warnings.js';
import { resolveReframe, type Framing, type ReframeRequest } from './reframe-source.js';
import { runTool, type ToolDeps } from './run-tool.js';

export interface BarProbe {
  readonly sourcePath: string;
  readonly display: Size;
  readonly durationMs: number;
  readonly signal?: AbortSignal;
}

/**
 * The real picture when the clip is letterboxed or pillarboxed, else undefined. A failed sample
 * (odd file, no keyframes) also gives undefined: the render then frames the clip as before.
 */
export async function detectBars(deps: ToolDeps, probe: BarProbe): Promise<Band | undefined> {
  const run = await runTool(deps, {
    tool: 'ffmpeg',
    args: barSampleArgs(probe),
    ...(probe.signal === undefined ? {} : { options: { signal: probe.signal } }),
  });
  if (!run.ok) return undefined;
  const frames = grayFrames(run.value.stdout, barSampleSize(probe.display));
  return detectBand(frames, probe.display);
}

export interface FramingRequest extends ReframeRequest {
  readonly sourcePath: string;
  readonly durationMs: number;
  readonly signal?: AbortSignal;
  /**
   * `white`: keep the picture on plain white instead of the blur-fill, and keep a landscape
   * clip horizontal on a portrait canvas (decision 0015). Not reachable from a plan until the
   * lead adds the plan field; absent means today's framing.
   */
  readonly backdrop?: 'white';
}

export interface FramingOutcome extends Framing {
  readonly warning?: SourceWarning;
}

/**
 * The footage's framing: a blur-fill around the real picture when the clip has bars (its crop
 * follows the face inside the band, as auto-reframe does), else auto-reframe as before.
 */
export async function resolveFraming(deps: ToolDeps, req: FramingRequest): Promise<FramingOutcome> {
  const white = req.backdrop === 'white';
  const detected = await detectBars(deps, req);
  const band = white ? houseBand(detected, req.display, req.size) : detected;
  if (band === undefined) return resolveReframe(req);
  const layout = (white ? houseLayout : fillLayout)(req.display, band, req.size);
  const inner = await resolveReframe({
    ...req,
    display: bandSize(layout),
    size: layout.picture,
    mapSamples: (samples) => bandSamples(samples, layout),
  });
  const path = inner.path ?? centreFillPath(layout);
  const fill = white ? { layout, path, backdrop: 'white' as const } : { layout, path };
  return inner.warning === undefined ? { fill } : { fill, warning: inner.warning };
}
