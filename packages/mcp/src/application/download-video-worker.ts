import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { DownloadJobInput, DownloadJobResult, Job } from '../domain/job.js';
import { expectedLengthMs, lowQualityIssue, sourceFileName } from '../domain/video-source.js';
import type { ClipInspector } from '../ports/clip-inspector.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { ProgressFn } from '../ports/clip-analyzer.port.js';
import type { SourceStore } from '../ports/source-store.port.js';
import type { Logger } from '../ports/logger.port.js';
import type { DownloadProgress, VideoFetcher } from '../ports/video-fetcher.port.js';
import type { JobWorker } from './job-queue.js';

export interface DownloadWorkerDeps {
  readonly fetcher: VideoFetcher;
  readonly store: SourceStore;
  readonly inspector: ClipInspector;
  readonly clock: Clock;
  /** Where a temp folder that could not be removed is reported. */
  readonly logger?: Logger;
}

/** How far the saved file's length may be from the video's before it counts as cut short. */
const LENGTH_SLACK_MS = 2000;
const MERGING_PERCENT = 97;
const SAVING_PERCENT = 99;

function shorter(): EngineError {
  return engineError(
    'DOWNLOAD_INCOMPLETE',
    'The download is shorter than the video.',
    'Try again; if it keeps happening, update yt-dlp.',
  );
}

function toStage(progress: DownloadProgress): { stage: string; percent: number } {
  return progress.stage === 'merging'
    ? { stage: 'merging', percent: MERGING_PERCENT }
    : { stage: 'downloading', percent: progress.percent ?? 0 };
}

type Ctx = { signal: AbortSignal; onProgress: ProgressFn };

/**
 * Never fails the job: on Windows the folder can stay locked (EBUSY, EPERM) for a while, e.g. by
 * yt-dlp's child ffmpeg, which still runs after a cancel.
 * TODO(platform): kill yt-dlp's whole process tree on cancel (packages/platform ProcessRunner),
 * so its ffmpeg stops too and the folder is free at once.
 */
async function removeTempSafely(deps: DownloadWorkerDeps, key: string): Promise<void> {
  try {
    await deps.store.removeTemp(key);
  } catch (error) {
    deps.logger?.warn('could not remove a download temp folder', {
      key,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Fetches into the temp folder and checks the file is as long as the video. */
async function fetchChecked(
  deps: DownloadWorkerDeps,
  req: { job: Job; input: DownloadJobInput; ctx: Ctx },
): Promise<Result<{ path: string; lowQuality: boolean; durationMs: number }, EngineError>> {
  const { job, input, ctx } = req;
  const { range } = input;
  const folder = await deps.store.tempDir(job.key);
  const got = await deps.fetcher.download(
    {
      url: input.url,
      videoId: input.videoId,
      folder,
      ...(range === undefined ? {} : { range }),
      ...(input.expectedBytes === undefined ? {} : { expectedBytes: input.expectedBytes }),
    },
    {
      signal: ctx.signal,
      onProgress: (p) => {
        ctx.onProgress(toStage(p));
      },
    },
  );
  if (!got.ok) return got;
  const facts = await deps.inspector.inspect({ path: got.value.path, spanMs: 1000 });
  if (!facts.ok) return facts;
  if (
    Math.abs(facts.value.durationMs - expectedLengthMs(input.durationSec, range)) > LENGTH_SLACK_MS
  ) {
    // Kept, a retry would get yt-dlp's "already downloaded" and fail the same way forever.
    await removeTempSafely(deps, job.key);
    return err(shorter());
  }
  return ok({ ...got.value, durationMs: facts.value.durationMs });
}

function sidecarOf(input: DownloadJobInput, extra: { at: string; version: string }) {
  const { range } = input;
  return {
    url: input.url,
    videoId: input.videoId,
    title: input.title,
    channel: input.channel,
    downloadedAt: extra.at,
    ytDlpVersion: extra.version,
    ...(input.licence === undefined ? {} : { licence: input.licence }),
    ...(range === undefined ? {} : { range }),
  };
}

/** Fetches, checks the length, then moves the file into sources. */
async function download(
  deps: DownloadWorkerDeps,
  job: Job,
  ctx: Ctx,
): Promise<Result<DownloadJobResult, EngineError>> {
  const input = job.input.download;
  if (input === undefined) {
    return err(engineError('INTERNAL', `Download job ${job.id} has no video.`));
  }
  ctx.onProgress({ stage: 'checking', percent: 0 });
  const tools = await deps.fetcher.available();
  if (!tools.ok) return tools;
  const fetched = await fetchChecked(deps, { job, input, ctx });
  if (!fetched.ok) return fetched;
  if (ctx.signal.aborted) return err(engineError('ABORTED', 'The download was cancelled.'));
  ctx.onProgress({ stage: 'saving', percent: SAVING_PERCENT });
  const saved = await deps.store.commit({
    tempFile: fetched.value.path,
    fileName: sourceFileName(input.videoId, input.range),
    sidecar: sidecarOf(input, { at: deps.clock.isoNow(), version: tools.value.version }),
  });
  if (!saved.ok) return saved;
  await removeTempSafely(deps, job.key);
  const { range } = input;
  return ok({
    path: saved.value,
    videoId: input.videoId,
    title: input.title,
    channel: input.channel,
    durationMs: fetched.value.durationMs,
    lowQuality: fetched.value.lowQuality,
    ...(input.licence === undefined ? {} : { licence: input.licence }),
    ...(range === undefined ? {} : { range }),
  });
}

/**
 * Downloads a video into the sources folder. A failed or interrupted job keeps its temp folder,
 * so a retry resumes yt-dlp's partial file; a cancelled job removes it. The queue calls
 * `cleanup` for failures, cancels and restarts alike and tells them apart nowhere, so the
 * cancel is handled here in `run`, where the abort signal is known.
 */
export function createDownloadWorker(deps: DownloadWorkerDeps): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, ctx) => {
      const result = await download(deps, job, ctx);
      if (ctx.signal.aborted) {
        await removeTempSafely(deps, job.key);
        return result.ok ? err(engineError('ABORTED', 'The download was cancelled.')) : result;
      }
      if (!result.ok) return result;
      return ok({
        download: result.value,
        ...(result.value.lowQuality ? { warnings: [lowQualityIssue()] } : {}),
      });
    },
    cleanup: () => Promise.resolve(),
  };
}
