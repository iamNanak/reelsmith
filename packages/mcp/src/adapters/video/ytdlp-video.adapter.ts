import { isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';
import type { ProcessError, ProcessRunner, RunningProcess } from '@reelsmith/platform';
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

/** Turns progress lines into "downloading" reports with a percent that never goes down. */
function createReporter(expectedBytes: number | undefined, onProgress: OnProgress) {
  const tracker = createProgressTracker(expectedBytes);
  let percent: number | undefined;
  return (progress: ProgressLine): void => {
    percent = tracker.update(progress) ?? percent;
    onProgress?.({ stage: 'downloading', ...(percent === undefined ? {} : { percent }) });
  };
}

interface ReadOutcome {
  readonly path?: string;
  readonly readError?: unknown;
}

/**
 * Reads yt-dlp's output lines: progress goes to `onProgress`, the last other line is the path.
 * "merging" is reported once, after the output has ended, and only when ffmpeg merges the parts.
 */
async function readLines(
  stdout: NodeJS.ReadableStream,
  how: { expectedBytes: number | undefined; merges: boolean; onProgress: OnProgress },
): Promise<ReadOutcome> {
  const { merges, onProgress } = how;
  const report = createReporter(how.expectedBytes, onProgress);
  let path: string | undefined;
  try {
    for await (const raw of createInterface({ input: stdout, crlfDelay: Infinity })) {
      const line = raw.trim();
      const progress = parseProgressLine(line);
      if (progress !== undefined) report(progress);
      else if (line !== '') path = line;
    }
  } catch (readError) {
    return { readError };
  }
  if (merges) onProgress?.({ stage: 'merging' });
  return path === undefined ? {} : { path };
}

/** A path line counts only when it is absolute and inside the folder we asked for. */
function isOurFile(path: string | undefined, folder: string): path is string {
  return path !== undefined && isAbsolute(path) && path.startsWith(folder);
}

function readFailed(cause: unknown): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    'Could not read the output of yt-dlp.',
    cause instanceof Error ? cause.message : undefined,
  );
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
  let proc: RunningProcess;
  try {
    proc = options.runner.spawn(
      { file: t.value.program, args: downloadArgs(req, t.value) },
      signalOf(opts.signal),
    );
  } catch (cause) {
    return err(readFailed(cause));
  }
  const merges = t.value.ffmpeg !== undefined;
  const read = await readLines(proc.stdout, {
    expectedBytes: req.expectedBytes,
    merges,
    onProgress: opts.onProgress,
  });
  const exit = await proc.done();
  if (!exit.ok) return err(failure(exit.error));
  if (read.readError !== undefined) return err(readFailed(read.readError));
  if (!isOurFile(read.path, req.folder)) return err(noFile());
  return ok({ path: read.path, lowQuality: !merges });
}

/** Downloads with the yt-dlp on the user's computer; Reelsmith never ships it. */
export function createYtDlpVideoFetcher(options: YtDlpVideoOptions): VideoFetcher {
  return {
    available: () => findTools(options),
    probe: (url, opts) => probeVideo(options, url, opts?.signal),
    download: (req, opts = {}) => downloadVideo(options, req, opts),
  };
}
