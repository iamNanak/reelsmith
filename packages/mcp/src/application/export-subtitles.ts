import {
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type FrameRate,
  type PlanIssue,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import type { Job, JobResult } from '../domain/job.js';
import { subtitlePathFor } from '../domain/naming.js';
import type { SubtitleFile, SubtitleFormat, SubtitleMaker } from '../ports/subtitle-maker.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import type { JobQueue } from './job-queue.js';
import { applyRenderOptions } from '../domain/render-options.js';

export interface ExportSubtitlesDeps {
  readonly queue: JobQueue;
  readonly work: WorkStore;
  /** Optional like the share copier: an engine without one answers SUBTITLES_UNAVAILABLE. */
  readonly subtitleMaker?: SubtitleMaker;
}

export interface WrittenSubtitle {
  readonly format: SubtitleFormat;
  readonly path: string;
  /** The translation language, on a translation file only. */
  readonly lang?: string;
}

export interface ExportedSubtitles {
  readonly files: WrittenSubtitle[];
  /** Warnings that did not stop the export (SUBTITLE_CUE_LONG). */
  readonly warnings: PlanIssue[];
}

export interface ExportSubtitlesRequest {
  readonly jobId: string;
  readonly formats: readonly SubtitleFormat[];
  /** Also write `take1.<lang>.srt` from `captions.translation`. */
  readonly translation?: boolean;
}

/** The first rendered canvas: its file name names the subtitles, its report times them. */
interface FirstOutput {
  readonly outputPath: string;
  readonly frameRate: FrameRate;
  readonly durationMs: number;
}

/**
 * Subtitle files for a finished render, written beside its first reel ("take1.mp4" →
 * "take1.srt", with `translation` also "take1.<lang>.srt"). Pure text work from the saved plan
 * and analysis: no re-render. Nothing is written when the maker fails. Running it again
 * overwrites the same files with the same text.
 */
export async function exportSubtitles(
  deps: ExportSubtitlesDeps,
  req: ExportSubtitlesRequest,
): Promise<Result<ExportedSubtitles, EngineError>> {
  const { subtitleMaker } = deps;
  if (subtitleMaker === undefined) {
    return err(unavailable());
  }
  const job = await deps.queue.get(req.jobId);
  const first = firstOutput(job, req.jobId);
  if (!first.ok) {
    return first;
  }
  const saved = await loadPlanAndAnalysis(deps.work, job);
  if (!saved.ok) {
    return saved;
  }
  const made = subtitleMaker.make({
    ...saved.value,
    frameRate: first.value.frameRate,
    durationMs: first.value.durationMs,
    formats: [...new Set(req.formats)],
    ...(req.translation === true ? { translation: true } : {}),
  });
  if (!made.ok) {
    return made;
  }
  const written = await writeFiles(deps.work, first.value.outputPath, made.value.files);
  return written.ok ? ok({ files: written.value, warnings: made.value.warnings }) : written;
}

function unavailable(): EngineError {
  return engineError(
    'SUBTITLES_UNAVAILABLE',
    'This Reelsmith engine cannot make subtitle files.',
    'Update Reelsmith, or restart the server.',
  );
}

/** The render's plan as drawn: words its censor option hid are masked here too. */
async function loadPlanAndAnalysis(
  work: WorkStore,
  job: Job | undefined,
): Promise<Result<{ plan: EditPlan; analysis: Analysis }, EngineError>> {
  const plan = await work.loadPlan(job?.input.planId ?? '');
  if (!plan.ok) {
    return plan;
  }
  const stored = await work.loadAnalysis(plan.value.source.analysisId);
  if (!stored.ok) {
    return stored;
  }
  const { analysis } = stored.value;
  const options = job?.input.render ?? {};
  return ok({ plan: applyRenderOptions({ plan: plan.value, analysis, options }).plan, analysis });
}

async function writeFiles(
  work: WorkStore,
  reelPath: string,
  files: readonly SubtitleFile[],
): Promise<Result<WrittenSubtitle[], EngineError>> {
  const written: WrittenSubtitle[] = [];
  for (const file of files) {
    const path = subtitlePathFor(reelPath, file.format, file.lang);
    const saved = await work.writeReelText(path, file.text);
    if (!saved.ok) {
      return saved;
    }
    const lang = file.lang === undefined ? {} : { lang: file.lang };
    written.push({ format: file.format, path, ...lang });
  }
  return ok(written);
}

/** The first canvas of a finished render job, or why there is none. */
function firstOutput(job: Job | undefined, jobId: string): Result<FirstOutput, EngineError> {
  if (job === undefined) {
    return err(
      engineError(
        'JOB_NOT_FOUND',
        `There is no job "${jobId}".`,
        'Use the jobId returned by render.',
      ),
    );
  }
  if (job.kind !== 'render') {
    return err(
      engineError(
        'JOB_NOT_RENDER',
        `Job "${jobId}" is a ${job.kind} job, not a render.`,
        'Pass the jobId returned by render.',
      ),
    );
  }
  const first = job.state === 'succeeded' ? firstOfResult(job.result) : undefined;
  if (first === undefined) {
    return err(
      engineError(
        'JOB_NOT_FINISHED',
        notFinishedMessage(jobId, job.state),
        waiting(job.state)
          ? 'Wait for it with job_status, then call export_subtitles again.'
          : 'Render the plan again, then call export_subtitles with the new jobId.',
      ),
    );
  }
  return ok({
    outputPath: first.outputPath,
    frameRate: first.report.frameRate,
    durationMs: first.report.durationMs,
  });
}

/** `outputs[0]`, or the single `outputPath` + `report` of a result without `outputs`. */
function firstOfResult(
  result: JobResult | undefined,
): { outputPath: string; report: RenderReport } | undefined {
  const first = result?.outputs?.[0];
  if (first !== undefined) {
    return first;
  }
  if (result?.outputPath === undefined || result.report === undefined) {
    return undefined;
  }
  return { outputPath: result.outputPath, report: result.report };
}

function notFinishedMessage(jobId: string, state: Job['state']): string {
  if (waiting(state)) return `Render "${jobId}" has not finished yet (${state}).`;
  if (state === 'succeeded') return `Render "${jobId}" succeeded but has no reel report to read.`;
  return `Render "${jobId}" did not finish (${state}).`;
}

function waiting(state: Job['state']): boolean {
  return state === 'queued' || state === 'running';
}
