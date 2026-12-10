import {
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { Job } from '../domain/job.js';
import { subtitlePathFor } from '../domain/naming.js';
import type { SubtitleFile, SubtitleFormat, SubtitleMaker } from '../ports/subtitle-maker.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { firstOutput } from './finished-render.js';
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
  const first = firstOutput(job, { jobId: req.jobId, tool: 'export_subtitles' });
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
