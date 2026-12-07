import { execFile } from 'node:child_process';
import { rename, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import {
  buildTimeline,
  engineError,
  err,
  ok,
  type EngineError,
  type RenderReport,
} from '@reelsmith/schema';
import type { Clock } from '../../ports/clock.port.js';
import { FAKE_STYLE_ID, missingFile, unknownStyle } from './fake-engine.adapter.js';
import type { ReelRenderer, RenderRequest } from '../../ports/reel-renderer.port.js';

const run = promisify(execFile);

export interface FakeRendererOptions {
  readonly clock: Clock;
  /** Pause per progress step. */
  readonly stepMs?: number;
  readonly steps?: number;
  /** When set, writes a real (short) testsrc MP4 with this ffmpeg; else a placeholder file. */
  readonly ffmpegPath?: string;
  /** Fail half way with this error (e.g. DISK_FULL), leaving a `.part` file behind. */
  readonly failWith?: EngineError;
  /** Called when a render starts and ends; tests use it to check renders never overlap. */
  readonly onActive?: (active: boolean) => void;
}

/**
 * Simulates a render: progress through render and encode stages, a `.part` file that is
 * renamed when done, and a RenderReport whose caption events come from the real timeline.
 */
export function createFakeReelRenderer(options: FakeRendererOptions): ReelRenderer {
  return {
    render: async (req) => {
      options.onActive?.(true);
      try {
        return await renderFake(options, req);
      } finally {
        options.onActive?.(false);
      }
    },
  };
}

async function renderFake(options: FakeRendererOptions, req: RenderRequest) {
  const refused = await preflight(req);
  if (refused !== undefined) {
    return err(refused);
  }
  const part = `${req.outPath}.part`;
  await writeFile(part, 'reelsmith fake render in progress\n');
  const stopped = await simulateSteps(options, req);
  if (stopped !== undefined) {
    return err(stopped);
  }
  const timeline = buildTimeline(req.plan, req.analysis);
  await writeOutput(options.ffmpegPath, {
    part,
    durationMs: timeline.durationMs,
    signal: req.signal,
  });
  await rename(part, req.outPath);
  return ok(reportFor(req, timeline));
}

/** Progress through render and encode stages; the error that stopped it, if any. */
async function simulateSteps(
  options: FakeRendererOptions,
  req: RenderRequest,
): Promise<EngineError | undefined> {
  const steps = options.steps ?? 10;
  for (let i = 0; i < steps; i++) {
    req.onProgress?.({ stage: i < steps / 2 ? 'render' : 'encode', percent: (i / steps) * 100 });
    await options.clock.delay(options.stepMs ?? 0, req.signal);
    if (req.signal?.aborted === true) {
      return engineError('ABORTED', 'Render was cancelled.');
    }
    if (options.failWith !== undefined && i >= steps / 2) {
      return options.failWith;
    }
  }
  return undefined;
}

/** The real renderer's checks before ffmpeg starts: the clip is there, the style is known. */
async function preflight(req: RenderRequest): Promise<EngineError | undefined> {
  const missing = await missingFile(req.analysis.media.path);
  if (missing !== undefined) {
    return missing;
  }
  if (req.plan.style.id !== FAKE_STYLE_ID) {
    const issue = unknownStyle(req.plan.style.id);
    return engineError(issue.code, `${issue.message} at ${issue.path}`, issue.hint);
  }
  return undefined;
}

async function writeOutput(
  ffmpegPath: string | undefined,
  out: { part: string; durationMs: number; signal?: AbortSignal | undefined },
): Promise<void> {
  if (ffmpegPath === undefined) {
    await writeFile(out.part, 'reelsmith fake render (no ffmpeg found, so this is not a video)\n');
    return;
  }
  const seconds = Math.min(3, Math.max(0.5, out.durationMs / 1000)).toFixed(2);
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=540x960:rate=30',
  ];
  args.push('-t', seconds, '-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', '-f', 'mp4', out.part);
  await run(ffmpegPath, args, out.signal === undefined ? {} : { signal: out.signal });
}

type CaptionEvent = RenderReport['captionEvents'][number];

/** One event per shown word; a word joined to a `captions.replace` span stretches that span. */
function captionEvents(words: ReturnType<typeof buildTimeline>['words']): CaptionEvent[] {
  const events: CaptionEvent[] = [];
  for (const word of words) {
    const last = events.at(-1);
    if (word.joinedTo !== undefined && last?.word === word.joinedTo) {
      events[events.length - 1] = { ...last, endMs: word.output.endMs };
    } else {
      events.push({ word: word.i, text: word.text, ...word.output });
    }
  }
  return events;
}

function reportFor(req: RenderRequest, timeline: ReturnType<typeof buildTimeline>): RenderReport {
  return {
    version: 1,
    outputPath: req.outPath,
    durationMs: timeline.durationMs,
    frameRate: req.analysis.media.frameRate ?? { num: 30, den: 1 },
    frames: Math.round((timeline.durationMs / 1000) * 30),
    captionEvents: captionEvents(timeline.words),
    cueEvents: [],
    stageMs: { render: 0, encode: 0 },
    issues: [],
  };
}
