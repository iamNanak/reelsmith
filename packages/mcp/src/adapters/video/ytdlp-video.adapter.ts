import { createInterface } from 'node:readline';
import type { ProcessError, ProcessRunner } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { classifyYtDlpError, downloaderMissing } from '../../domain/ytdlp-errors.js';
import {
  createProgressTracker,
  parseProgressLine,
  type ProgressLine,
} from '../../domain/ytdlp-progress.js';
import { parseProbe, type VideoInfo } from '../../domain/video-probe.js';
import type {
  DownloadProgress,
  FetcherTools,
  VideoDownloadRequest,
  VideoDownloadResult,
  VideoFetcher,
} from '../../ports/video-fetcher.port.js';
import { downloadArgs, probeArgs } from './ytdlp-video-args.js';

export interface YtDlpVideoOptions {
  readonly runner: ProcessRunner;
  readonly findBinary: (name: string) => Promise<string | undefined>;
}

const PERCENT_DONE_STAGE = 95;

function failure(error: ProcessError): EngineError {
  if (error.kind === 'aborted') return engineError('ABORTED', 'The download was cancelled.');
  if (error.kind === 'not-found' || error.kind === 'not-executable') return downloaderMissing();
  return classifyYtDlpError(error.stderrTail);
}

function rangeNeedsFfmpeg(): EngineError {
  return engineError(
    'LINK_RANGE_NEEDS_FFMPEG',
    'Downloading only part of a video needs ffmpeg.',
    'Install ffmpeg (macOS: brew install ffmpeg), or download the whole video.',
  );
}

function noFile(): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    'yt-dlp finished without writing a file.',
    'The video may be larger than 8 GB, or yt-dlp skipped it; try a shorter part with from and to.',
  );
}

type OnProgress = ((p: DownloadProgress) => void) | undefined;

/** Turns progress lines into reports: rising percents, then "merging" once. */
function createReporter(expectedBytes: number | undefined, onProgress: OnProgress) {
  const tracker = createProgressTracker(expectedBytes);
  let percent: number | undefined;
  let merging = false;
  return (progress: ProgressLine): void => {
    percent = tracker.update(progress) ?? percent;
    onProgress?.({ stage: 'downloading', ...(percent === undefined ? {} : { percent }) });
    const full = percent === undefined || percent >= PERCENT_DONE_STAGE;
    if (progress.status === 'finished' && full && !merging) {
      merging = true;
      onProgress?.({ stage: 'merging' });
    }
  };
}

/** Reads yt-dlp's output lines: progress goes to `onProgress`, the last other line is the path. */
async function readLines(
  stdout: NodeJS.ReadableStream,
  expectedBytes: number | undefined,
  onProgress: OnProgress,
): Promise<string | undefined> {
  const report = createReporter(expectedBytes, onProgress);
  let path: string | undefined;
  for await (const raw of createInterface({ input: stdout, crlfDelay: Infinity })) {
    const line = raw.trim();
    const progress = parseProgressLine(line);
    if (progress !== undefined) report(progress);
    else if (line !== '') path = line;
  }
  return path;
}

const signalOf = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

/** Finds yt-dlp, its version, and the optional ffmpeg and deno next to it. */
async function findTools(options: YtDlpVideoOptions): Promise<Result<FetcherTools, EngineError>> {
  const program = await options.findBinary('yt-dlp');
  if (program === undefined) return err(downloaderMissing());
  const run = await options.runner.run({ file: program, args: ['--version'] });
  if (!run.ok) return err(failure(run.error));
  const [ffmpeg, deno] = await Promise.all([
    options.findBinary('ffmpeg'),
    options.findBinary('deno'),
  ]);
  return ok({
    program,
    version: new TextDecoder().decode(run.value.stdout).trim(),
    ...(ffmpeg === undefined ? {} : { ffmpeg }),
    ...(deno === undefined ? {} : { deno }),
  });
}

async function probeVideo(
  options: YtDlpVideoOptions,
  url: string,
  signal: AbortSignal | undefined,
): Promise<Result<VideoInfo, EngineError>> {
  const t = await findTools(options);
  if (!t.ok) return t;
  const run = await options.runner.run(
    { file: t.value.program, args: probeArgs(url, t.value) },
    signalOf(signal),
  );
  if (!run.ok) return err(failure(run.error));
  try {
    return parseProbe(JSON.parse(new TextDecoder().decode(run.value.stdout)));
  } catch {
    return parseProbe(undefined);
  }
}

async function downloadVideo(
  options: YtDlpVideoOptions,
  req: VideoDownloadRequest,
  opts: { signal?: AbortSignal; onProgress?: (p: DownloadProgress) => void },
): Promise<Result<VideoDownloadResult, EngineError>> {
  const t = await findTools(options);
  if (!t.ok) return t;
  if (req.range !== undefined && t.value.ffmpeg === undefined) return err(rangeNeedsFfmpeg());
  const proc = options.runner.spawn(
    { file: t.value.program, args: downloadArgs(req, t.value) },
    signalOf(opts.signal),
  );
  const path = await readLines(proc.stdout, req.expectedBytes, opts.onProgress);
  const exit = await proc.done();
  if (!exit.ok) return err(failure(exit.error));
  if (path === undefined) return err(noFile());
  return ok({ path, lowQuality: t.value.ffmpeg === undefined });
}

/** Downloads with the yt-dlp on the user's computer; Reelsmith never ships it. */
export function createYtDlpVideoFetcher(options: YtDlpVideoOptions): VideoFetcher {
  return {
    available: () => findTools(options),
    probe: (url, opts) => probeVideo(options, url, opts?.signal),
    download: (req, opts = {}) => downloadVideo(options, req, opts),
  };
}
