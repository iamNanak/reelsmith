import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { ProcessError, ProcessRunner, RunningProcess } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { classifyYtDlpError, downloaderMissing } from '../../domain/ytdlp-errors.js';
import {
  createProgressTracker,
  parseProgressLine,
  type ProgressLine,
} from '../../domain/ytdlp-progress.js';
import { pickDownloadedFile } from '../../domain/ytdlp-output.js';
import { parseProbe, type VideoInfo } from '../../domain/video-probe.js';
import { rangeNeedsFfmpeg } from '../../domain/video-source.js';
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
  /** The names in a folder; [] when it cannot be read. Default: the real disk. */
  readonly listDir?: (folder: string) => Promise<string[]>;
}

const listFolder = (folder: string): Promise<string[]> => readdir(folder).catch((): string[] => []);

/** One `--version` check serves available, probe and download within this time. */
const TOOLS_TTL_MS = 30_000;

function failure(error: ProcessError): EngineError {
  if (error.kind === 'aborted') return engineError('ABORTED', 'The download was cancelled.');
  if (error.kind === 'not-found' || error.kind === 'not-executable') return downloaderMissing();
  return classifyYtDlpError(error.stderrTail);
}

function noFile(): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    'yt-dlp finished without writing a file.',
    'The video may be larger than 8 GB, or yt-dlp skipped it; try a shorter part with from and to.',
  );
}

type OnProgress = ((p: DownloadProgress) => void) | undefined;

/**
 * Turns progress lines into "downloading" reports with a percent that never goes down; only
 * when the whole percent changes, as yt-dlp prints many lines a second.
 */
function createReporter(expectedBytes: number | undefined, onProgress: OnProgress) {
  const tracker = createProgressTracker(expectedBytes);
  let percent: number | undefined;
  let shown: { whole: number | undefined } | undefined;
  return (progress: ProgressLine): void => {
    percent = tracker.update(progress) ?? percent;
    const whole = percent === undefined ? undefined : Math.floor(percent);
    if (shown?.whole === whole) return;
    shown = { whole };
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

/** The saved file is looked up in the folder; the printed path is only a hint for its name. */
async function savedFile(
  options: YtDlpVideoOptions,
  req: VideoDownloadRequest,
  printed: string | undefined,
): Promise<string | undefined> {
  const names = await (options.listDir ?? listFolder)(req.folder);
  const name = pickDownloadedFile(names, {
    videoId: req.videoId,
    ...(printed === undefined ? {} : { printed }),
  });
  return name === undefined ? undefined : join(req.folder, name);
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

type ToolsFn = () => Promise<Result<FetcherTools, EngineError>>;

/** Shares one successful findTools for TOOLS_TTL_MS; a failure is asked again next time. */
function cachedTools(options: YtDlpVideoOptions): ToolsFn {
  let cached: { at: number; tools: Promise<Result<FetcherTools, EngineError>> } | undefined;
  return () => {
    if (cached !== undefined && Date.now() - cached.at < TOOLS_TTL_MS) return cached.tools;
    const entry = { at: Date.now(), tools: findTools(options) };
    cached = entry;
    void entry.tools.then(
      (r) => {
        if (!r.ok && cached === entry) cached = undefined;
      },
      () => {
        if (cached === entry) cached = undefined;
      },
    );
    return entry.tools;
  };
}

async function probeVideo(
  setup: { options: YtDlpVideoOptions; tools: ToolsFn },
  url: string,
  signal: AbortSignal | undefined,
): Promise<Result<VideoInfo, EngineError>> {
  const { options } = setup;
  const t = await setup.tools();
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
  setup: { options: YtDlpVideoOptions; tools: ToolsFn },
  req: VideoDownloadRequest,
  opts: { signal?: AbortSignal; onProgress?: (p: DownloadProgress) => void },
): Promise<Result<VideoDownloadResult, EngineError>> {
  const { options } = setup;
  const t = await setup.tools();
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
  const path = await savedFile(options, req, read.path);
  if (path === undefined) return err(noFile());
  return ok({ path, lowQuality: !merges });
}

/** Downloads with the yt-dlp on the user's computer; Reelsmith never ships it. */
export function createYtDlpVideoFetcher(options: YtDlpVideoOptions): VideoFetcher {
  const setup = { options, tools: cachedTools(options) };
  return {
    available: setup.tools,
    probe: (url, opts) => probeVideo(setup, url, opts?.signal),
    download: (req, opts = {}) => downloadVideo(setup, req, opts),
  };
}
