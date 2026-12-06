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
  const part = `${req.outPath}.part`;
  await writeFile(part, 'reelsmith fake render in progress\n');
  const steps = options.steps ?? 10;
  for (let i = 0; i < steps; i++) {
    req.onProgress?.({ stage: i < steps / 2 ? 'render' : 'encode', percent: (i / steps) * 100 });
    await options.clock.delay(options.stepMs ?? 0, req.signal);
    if (req.signal?.aborted === true) {
      return err(engineError('ABORTED', 'Render was cancelled.'));
    }
    if (options.failWith !== undefined && i >= steps / 2) {
      return err(options.failWith);
    }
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

function reportFor(req: RenderRequest, timeline: ReturnType<typeof buildTimeline>): RenderReport {
  return {
    version: 1,
    outputPath: req.outPath,
    durationMs: timeline.durationMs,
    frameRate: req.analysis.media.frameRate ?? { num: 30, den: 1 },
    frames: Math.round((timeline.durationMs / 1000) * 30),
    captionEvents: timeline.words.map((word) => ({
      word: word.i,
      text: word.text,
      startMs: word.output.startMs,
      endMs: word.output.endMs,
    })),
    cueEvents: [],
    stageMs: { render: 0, encode: 0 },
    issues: [],
  };
}
