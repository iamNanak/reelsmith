import type { RenderLook } from './render-look.js';
import {
  err,
  ok,
  type Canvas,
  type EngineError,
  type FrameRate,
  type PlanIssue,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import type { SourceRange } from './time-range.js';
import type { RenderOptions, VoiceSummary } from './render-options.js';

export type JobKind =
  'analyze' | 'render' | 'clone' | 'story' | 'install' | 'export' | 'shots' | 'cut' | 'download';
export type JobState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface JobInput {
  /** analyze: the resolved, real clip path. */
  readonly clipPath?: string;
  readonly language?: string;
  /** render: the stored plan to render. */
  readonly planId?: string;
  /** render: voice clean-up and censoring asked for on top of the plan. */
  readonly render?: RenderOptions;
  /** render: emoji pops, transitions and auto colour on top of the plan; absent adds none. */
  readonly look?: RenderLook;
  /** clone: the resolved, real reel paths, the profile name and id. */
  readonly files?: readonly string[];
  readonly name?: string;
  readonly profileId?: string;
  /** story: the script and how to time and colour it. */
  readonly story?: StoryJobInput;
  /** install: the asset ids to download (only ones not installed when it was asked). */
  readonly assetIds?: readonly string[];
  /** shots: the analysis whose clip (clipPath) is scanned for shots and keyframes. */
  readonly analysisId?: string;
  /** cut: the clip of a long source (analysisId) to cut out and analyse on its own. */
  readonly clipId?: string;
  /** download: the video to fetch from a link, and the part of it when only a part is asked. */
  readonly download?: DownloadJobInput;
  /** export: the finished reel to build the editor project from. */
  readonly project?: ProjectJobInput;
}

/** A video to download from a link (the download tool). */
export interface DownloadJobInput {
  readonly url: string;
  readonly videoId: string;
  readonly title: string;
  readonly channel: string;
  readonly licence?: string;
  readonly durationSec: number;
  readonly range?: SourceRange;
  /** The probe's size estimate, for the percent. */
  readonly expectedBytes?: number;
}

/** A downloaded video, saved under the sources folder. */
export interface DownloadJobResult {
  readonly path: string;
  readonly videoId: string;
  readonly title: string;
  readonly channel: string;
  readonly licence?: string;
  readonly durationMs: number;
  readonly range?: SourceRange;
  /** ffmpeg was missing, so the video was taken at a lower quality. */
  readonly lowQuality: boolean;
}

/** The render a project export is built from: its plan and first reel (export_project). */
export interface ProjectJobInput {
  readonly renderJobId: string;
  readonly reelPath: string;
  readonly canvas: Canvas;
  readonly frameRate: FrameRate;
  readonly durationMs: number;
  /** Also render the graphics overlay (ProRes 4444 with alpha). */
  readonly overlay: boolean;
  /** The render's social look: its emoji pops and flashes go on the overlay too. */
  readonly look?: RenderLook;
}

/** Files a project export wrote beside the reel. */
export interface ProjectFilesResult {
  readonly fcpxmlPath: string;
  readonly xmemlPath: string;
  readonly overlayPath?: string;
  /** The spoken-word SRT the editors can import as captions; absent when nothing is said. */
  readonly subtitlePath?: string;
}

/** A story to turn into a backdrop clip plus an analysis (the story tool). */
export interface StoryJobInput {
  /** `story-<hash>`: the work folder of the backdrop, and the analysisId of a paced story. */
  readonly storyId: string;
  readonly script: string;
  /** The backdrop's file name (and so the reel's), e.g. "Why sleep matters.mp4". */
  readonly fileName: string;
  /** Backdrop colours, `#rrggbb`, dark first. */
  readonly colors: readonly string[];
  /** Paced story: words per minute. */
  readonly wpm?: number;
  /** Voiceover story: the resolved, real path of the user's own audio. */
  readonly voiceoverPath?: string;
}

/** One rendered canvas of a reel. */
export interface ReelOutput {
  readonly canvas: Canvas;
  readonly outputPath: string;
  readonly report: RenderReport;
  /**
   * A file under 28 MB to share: the reel itself when it is small enough, else its
   * "… share.mp4" copy. Absent when no copy could be made (the report says why).
   */
  readonly shareOutputPath?: string;
  /** The earlier render this one did not overwrite ("take1.mp4" beside "take1 (2).mp4"). */
  readonly previousPath?: string;
}

export interface JobResult {
  readonly analysisId?: string;
  /** render: the first canvas's file and report (what `look` shows by default). */
  readonly outputPath?: string;
  readonly report?: RenderReport;
  /** render: the first canvas's file to share (under 28 MB), when there is one. */
  readonly shareOutputPath?: string;
  /** render: every canvas, in plan order. */
  readonly outputs?: readonly ReelOutput[];
  /** render: what was done to the voice (clean-up level, censored words). */
  readonly voice?: VoiceSummary;
  /** clone: the saved StyleProfile's id. */
  readonly profileId?: string;
  /** install: the asset ids now on disk, and the bytes this job downloaded. */
  readonly installed?: readonly string[];
  readonly downloadedBytes?: number;
  /** export: the editor project files. */
  readonly project?: ProjectFilesResult;
  /** shots: how many shots the clip has. */
  readonly shotCount?: number;
  /** render of a clip plan: the cover image beside the reel. */
  readonly coverPath?: string;
  /** cut: the clip's own file; analysisId is then that file's analysis. */
  readonly cut?: {
    readonly path: string;
    readonly offsetMs: number;
    readonly mode: 'copy' | 'encode';
  };
  /** download: the saved video. */
  readonly download?: DownloadJobResult;
  /** Things that did not stop the job but the agent should hear about (missing models…). */
  readonly warnings?: readonly PlanIssue[];
}

/**
 * One unit of heavy work (an analysis or a render). Persisted as JSON after every change, so
 * another server process (a second host app) and a restarted server can read it.
 */
export interface Job {
  readonly id: string;
  readonly kind: JobKind;
  /** Jobs with the same key are the same work: same planId, or same clip file. */
  readonly key: string;
  readonly state: JobState;
  readonly stage: string;
  readonly percent: number;
  /** The server process that runs it; when that pid is gone the job can never finish. */
  readonly ownerPid: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly input: JobInput;
  /** Where a render writes (`<outputPath>.part` until done); set when it starts running. */
  readonly outputPath?: string;
  /** Every file a render writes, one per canvas (the first is `outputPath`). */
  readonly outputPaths?: readonly string[];
  readonly result?: JobResult;
  readonly error?: EngineError;
}

export type JobEvent =
  | { readonly type: 'start'; readonly outputPaths?: readonly string[] }
  | { readonly type: 'progress'; readonly stage: string; readonly percent: number }
  | { readonly type: 'succeed'; readonly result: JobResult }
  | { readonly type: 'fail'; readonly error: EngineError }
  | { readonly type: 'cancel' };

export function isTerminal(state: JobState): boolean {
  return state === 'succeeded' || state === 'failed' || state === 'cancelled';
}

/**
 * The job state machine: queued → running(stage, %) → succeeded | failed | cancelled.
 * A queued job may also fail (server restart) or be cancelled. Terminal jobs never change.
 * Progress never goes backwards.
 */
export function applyJobEvent(job: Job, event: JobEvent, at: string): Result<Job, string> {
  if (isTerminal(job.state)) {
    return err(`job ${job.id} is already ${job.state}`);
  }
  const next = nextJob(job, event);
  if (next === undefined) {
    return err(`cannot ${event.type} job ${job.id} while it is ${job.state}`);
  }
  return ok({ ...next, updatedAt: at });
}

function nextJob(job: Job, event: JobEvent): Job | undefined {
  switch (event.type) {
    case 'start':
      return job.state === 'queued' ? started(job, event.outputPaths ?? []) : undefined;
    case 'progress':
      return job.state === 'running' ? progressed(job, event) : undefined;
    case 'succeed':
      return job.state === 'running'
        ? { ...job, state: 'succeeded', stage: 'done', percent: 100, result: event.result }
        : undefined;
    case 'fail':
      return { ...job, state: 'failed', stage: 'failed', error: event.error };
    case 'cancel':
      return { ...job, state: 'cancelled', stage: 'cancelled' };
  }
}

function started(job: Job, outputPaths: readonly string[]): Job {
  const base: Job = { ...job, state: 'running', stage: 'starting', percent: 0 };
  const [outputPath] = outputPaths;
  if (outputPath === undefined) {
    return base;
  }
  return outputPaths.length === 1 ? { ...base, outputPath } : { ...base, outputPath, outputPaths };
}

function progressed(job: Job, event: { stage: string; percent: number }): Job {
  const percent = Math.min(99, Math.max(job.percent, Math.round(event.percent)));
  return { ...job, stage: event.stage, percent };
}

const JOB_PREFIX: Readonly<Record<JobKind, string>> = {
  analyze: 'aj',
  render: 'rj',
  clone: 'cj',
  story: 'sj',
  install: 'ij',
  export: 'ej',
  shots: 'hj',
  cut: 'xj',
  download: 'dl',
};

/** Deterministic job ids: the same work gets the same id; a forced re-run adds `-2`, `-3`… */
export function jobIdFor(kind: JobKind, keyHash: string, attempt: number): string {
  const prefix = JOB_PREFIX[kind];
  const base = `${prefix}-${keyHash.slice(0, 12)}`;
  return attempt <= 1 ? base : `${base}-${String(attempt)}`;
}

/** A finished or still-running job with the same key can be reused instead of redone. */
export function isReusable(job: Job): boolean {
  return job.state === 'queued' || job.state === 'running' || job.state === 'succeeded';
}
