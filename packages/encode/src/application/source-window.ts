import { engineError, type Analysis, type FrameRate } from '@reelsmith/schema';
import { firstFrameArgs, gridOffset } from '../domain/first-frame.js';
import type { SourceFramesSpec } from '../domain/frame-mode.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { lutFades, onlyProblem, windowPlan } from '../domain/frame-window.js';
import type { LutGrade } from '../domain/grade-chain.js';
import { EncodeFailure } from './frame-stream.js';
import { runTool, stdoutText, type ToolDeps } from './run-tool.js';
import type { SourceMemo } from './source-memo.js';

export interface WindowDeps extends ToolDeps {
  /** Keeps each file's first-frame offset (`offset|path|sha256`). */
  readonly memo: SourceMemo;
}

export interface WindowRequest {
  readonly analysis: Analysis;
  /** The mask input the command reads, when there is one. */
  readonly maskPath?: string;
  readonly plan: FrameSpanPlan;
  readonly grade: LutGrade | undefined;
  /** The output frames to deliver: ascending, unique, inside the reel. */
  readonly only: readonly number[];
  readonly rate: FrameRate;
  readonly signal?: AbortSignal;
  /** Grid frames the clip's video and the mask hold; clamp each seek (inputSeek). */
  readonly videoFrames?: number;
  readonly maskFrames?: number;
}

/** Grid pts of a file's first video frame, probed once per file through the memo. */
async function offsetOf(deps: WindowDeps, req: WindowRequest, path: string): Promise<number> {
  const options = req.signal === undefined ? {} : { options: { signal: req.signal } };
  const key = `offset|${path}|${req.analysis.media.sha256}`;
  const probed = await deps.memo.once(key, () =>
    runTool(deps, { tool: 'ffprobe', args: firstFrameArgs(path), ...options }),
  );
  if (!probed.ok) throw new EncodeFailure(probed.error);
  return gridOffset(stdoutText(probed.value), req.rate);
}

/**
 * The window part of the source command for `only`: the grade fades that may pull its start
 * back, each input's first-frame offset, and the frames each input holds. A bad `only` is a
 * caller bug: INTERNAL.
 */
export async function windowFor(
  deps: WindowDeps,
  req: WindowRequest,
): Promise<NonNullable<SourceFramesSpec['window']>> {
  const problem = onlyProblem(req.only, req.plan.frameCount);
  if (problem !== undefined) throw new EncodeFailure(engineError('INTERNAL', problem));
  const offset = await offsetOf(deps, req, req.analysis.media.path);
  const maskOffset = req.maskPath === undefined ? offset : await offsetOf(deps, req, req.maskPath);
  const fades = lutFades(req.grade?.ranges ?? []);
  return {
    frame: windowPlan(req.plan, { only: req.only, rate: req.rate, offset, fades }),
    offset,
    maskOffset,
    ...(req.videoFrames === undefined ? {} : { videoFrames: req.videoFrames }),
    ...(req.maskFrames === undefined ? {} : { maskFrames: req.maskFrames }),
  };
}
