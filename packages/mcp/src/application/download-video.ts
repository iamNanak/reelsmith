import {
  engineError,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { Job } from '../domain/job.js';
import { checkRange, parseTimestamp, type SourceRange } from '../domain/time-range.js';
import { parseVideoLink, watchUrl, type VideoLink } from '../domain/video-link.js';
import { refusalOf, type VideoInfo } from '../domain/video-probe.js';
import {
  creditLine,
  diskNeeded,
  downloadKey,
  lowQualityIssue,
  MAX_SOURCE_SEC,
  rangeNeedsFfmpeg,
  sourceFileName,
} from '../domain/video-source.js';
import type { SourceFile, SourceStore } from '../ports/source-store.port.js';
import type { VideoFetcher } from '../ports/video-fetcher.port.js';
import type { FileInspector } from '../ports/work-store.port.js';
import type { JobQueue } from './job-queue.js';

const PROBE_MS = 25_000;
/** Temp folders of downloads nobody resumed for a week are removed at the next submit. */
const STALE_TEMP_MS = 7 * 24 * 60 * 60 * 1000;

export interface DownloadDeps {
  readonly fetcher: VideoFetcher;
  readonly store: SourceStore;
  readonly files: Pick<FileInspector, 'freeBytes'>;
  readonly queue: JobQueue;
  /** How long to wait for YouTube's answer; default 25 s. */
  readonly probeMs?: number;
}

export interface DownloadRequest {
  readonly url: string;
  readonly from?: string | number;
  readonly to?: string | number;
  readonly signal?: AbortSignal;
}

export interface DownloadPlan {
  readonly info: VideoInfo;
  readonly range?: SourceRange;
  /** The download job; absent when the video is already saved. */
  readonly job?: Job;
  readonly existing?: SourceFile;
  readonly warnings: readonly PlanIssue[];
}

type Bounds = { fromSec?: number; toSec?: number };

function parseBounds(req: DownloadRequest): Result<Bounds, EngineError> {
  const bounds: Bounds = {};
  if (req.from !== undefined) {
    const from = parseTimestamp(req.from);
    if (!from.ok) return from;
    bounds.fromSec = from.value;
  }
  if (req.to !== undefined) {
    const to = parseTimestamp(req.to);
    if (!to.ok) return to;
    bounds.toSec = to.value;
  }
  return ok(bounds);
}

/** Probes with a deadline; a timeout is LINK_NETWORK, a caller's abort stays as it is. */
async function probeInTime(
  deps: DownloadDeps,
  link: VideoLink,
  outer: AbortSignal | undefined,
): Promise<Result<VideoInfo, EngineError>> {
  const controller = new AbortController();
  const state = { timedOut: false };
  const timer = setTimeout(() => {
    state.timedOut = true;
    controller.abort();
  }, deps.probeMs ?? PROBE_MS);
  const onAbort = () => {
    controller.abort();
  };
  if (outer?.aborted === true) controller.abort();
  outer?.addEventListener('abort', onAbort, { once: true });
  try {
    const probed = await deps.fetcher.probe(link.url, { signal: controller.signal });
    if (probed.ok || !state.timedOut) return probed;
    return err(
      engineError(
        'LINK_NETWORK',
        'YouTube did not answer in time.',
        'Check the connection and try again.',
      ),
    );
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

function notEnoughSpace(needed: number, free: number): EngineError {
  const gb = (bytes: number): string => (bytes / 1e9).toFixed(1);
  return engineError(
    'DISK_FULL',
    `Not enough free space: need about ${gb(needed)} GB, ${gb(free)} GB free.`,
    'Free some space or download a shorter part with from and to.',
  );
}

function warningsFor(info: VideoInfo, hasFfmpeg: boolean): PlanIssue[] {
  const warnings: PlanIssue[] = [];
  if (!hasFfmpeg) {
    warnings.push(lowQualityIssue());
  }
  const credit = creditLine(info);
  if (credit !== undefined) {
    warnings.push({
      severity: 'warning',
      code: 'LINK_CREDIT',
      path: '',
      message: credit,
      hint: 'This video is under Creative Commons Attribution: keep this credit in the post.',
    });
  }
  return warnings;
}

function otherVideo(asked: string, got: string): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    `yt-dlp answered for video ${got}, not ${asked}.`,
    'Check the link; if it is right, update yt-dlp and try again.',
  );
}

/** The probe, then whether this video can be taken at all from its details. */
async function probeChecked(
  deps: DownloadDeps,
  link: VideoLink,
  signal: AbortSignal | undefined,
): Promise<Result<VideoInfo, EngineError>> {
  const probed = await probeInTime(deps, link, signal);
  if (!probed.ok) return probed;
  if (probed.value.videoId !== link.videoId) {
    return err(otherVideo(link.videoId, probed.value.videoId));
  }
  const refused = refusalOf(probed.value);
  return refused === undefined ? probed : err(refused);
}

interface Checked {
  /** The ID from the checked link: names the file, the job and the URL, never yt-dlp's. */
  readonly videoId: string;
  readonly info: VideoInfo;
  readonly range?: SourceRange;
  readonly hasFfmpeg: boolean;
}

/** Everything that can refuse a download, in order, before any file or job exists. */
async function check(
  deps: DownloadDeps,
  req: DownloadRequest,
): Promise<Result<Checked, EngineError>> {
  const link = parseVideoLink(req.url);
  if (!link.ok) return link;
  const bounds = parseBounds(req);
  if (!bounds.ok) return bounds;
  const tools = await deps.fetcher.available();
  if (!tools.ok) return tools;
  const probed = await probeChecked(deps, link.value, req.signal);
  if (!probed.ok) return probed;
  const info = probed.value;
  const { videoId } = link.value;
  const range = checkRange(bounds.value, info.durationSec, MAX_SOURCE_SEC);
  if (!range.ok) return range;
  const hasFfmpeg = tools.value.ffmpeg !== undefined;
  if (range.value !== undefined && !hasFfmpeg) return err(rangeNeedsFfmpeg());
  return ok({
    videoId,
    info,
    hasFfmpeg,
    ...(range.value === undefined ? {} : { range: range.value }),
  });
}

/**
 * Checks a link and starts its download as a job (the same video and part is the same job). A
 * video that is already saved comes back as `existing`, with no job.
 */
export async function submitDownload(
  deps: DownloadDeps,
  req: DownloadRequest,
): Promise<Result<DownloadPlan, EngineError>> {
  const checked = await check(deps, req);
  if (!checked.ok) return checked;
  const { videoId, info, range, hasFfmpeg } = checked.value;
  const warnings = warningsFor(info, hasFfmpeg);
  const base = { info, warnings, ...(range === undefined ? {} : { range }) };
  const existing = await deps.store.find(sourceFileName(videoId, range), videoId);
  if (existing !== undefined) return ok({ ...base, existing });
  const needed = diskNeeded(info.estimatedBytes);
  const free = await deps.files.freeBytes(deps.store.homeDir);
  if (free < needed) return err(notEnoughSpace(needed, free));
  await deps.store.removeStaleTemps(STALE_TEMP_MS);
  const key = downloadKey(videoId, range);
  const earlier = await deps.queue.findReusable(key);
  const job = await deps.queue.submit({
    kind: 'download',
    key,
    force: earlier?.state === 'succeeded',
    input: {
      download: {
        url: watchUrl(videoId),
        videoId,
        title: info.title,
        channel: info.channel,
        durationSec: info.durationSec,
        ...(info.licence === undefined ? {} : { licence: info.licence }),
        ...(range === undefined ? {} : { range }),
        ...(info.estimatedBytes === undefined ? {} : { expectedBytes: info.estimatedBytes }),
      },
    },
  });
  return ok({ ...base, job });
}
