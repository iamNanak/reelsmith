import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import { detectBand } from '../domain/bar-detect.js';
import { barSampleSize, grayFrames } from '../domain/bar-sample.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { cutEdges, outputQaArgs, type OutputQaSpec } from '../domain/output-qa-command.js';
import { parseQaLog } from '../domain/output-qa-log.js';
import { outputWarnings, type OutputWarning } from '../domain/output-qa.js';
import { frameToMs } from '../domain/rational.js';
import { runTool, type ToolDeps } from './run-tool.js';

/** What the reel was made from: enough to time its cuts and know whether it should sound. */
export interface OutputCheckRequest {
  readonly reelPath: string;
  readonly size: CanvasSize;
  readonly rate: FrameRate;
  readonly plan: FrameSpanPlan;
  readonly sourcePath: string;
  readonly sourceHasAudio: boolean;
  /** Music in the mix: the reel should sound even when the clip is silent. */
  readonly hasMusic: boolean;
  /** Output ranges where the plan holds a full-screen card or picture (no freeze warning). */
  readonly held?: readonly { readonly startMs: number; readonly endMs: number }[];
  readonly signal?: AbortSignal;
}

function qaSpec(req: OutputCheckRequest): OutputQaSpec {
  const durationMs = frameToMs(req.plan.frameCount, req.rate);
  const edges = req.sourceHasAudio ? cutEdges(req.plan.spans, req.rate) : [];
  return {
    reelPath: req.reelPath,
    size: req.size,
    durationMs,
    ...(edges.length === 0 ? {} : { source: { path: req.sourcePath, edges } }),
  };
}

/**
 * One cheap ffmpeg pass over the finished reel (output-qa-command.ts) → warnings for black,
 * frozen or silent stretches, bars and cuts that land in sound. Never fails the render: a pass
 * that cannot run (odd file, cancel) just gives no warnings.
 */
export async function checkOutput(
  deps: ToolDeps,
  req: OutputCheckRequest,
): Promise<OutputWarning[]> {
  const spec = qaSpec(req);
  const lines: string[] = [];
  const options = {
    onStderrLine: (line: string) => {
      lines.push(line);
    },
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  };
  const run = await runTool(deps, { tool: 'ffmpeg', args: outputQaArgs(spec), options });
  if (!run.ok) return [];
  const log = parseQaLog(lines, spec.durationMs);
  const band = detectBand(grayFrames(run.value.stdout, barSampleSize(req.size)), req.size);
  return outputWarnings(log, {
    durationMs: spec.durationMs,
    expectSound: req.sourceHasAudio || req.hasMusic,
    edges: spec.source?.edges ?? [],
    size: req.size,
    ...(band === undefined ? {} : { band }),
    ...(req.held === undefined ? {} : { held: req.held }),
  });
}
