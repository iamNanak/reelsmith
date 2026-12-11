import {
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import type { Job, JobResult, ProjectFilesResult, ProjectJobInput } from '../domain/job.js';
import { projectPathsFor, subtitlePathFor } from '../domain/naming.js';
import type { ProgressFn } from '../ports/clip-analyzer.port.js';
import type { ProjectExporter } from '../ports/project-exporter.port.js';
import type { SubtitleMaker } from '../ports/subtitle-maker.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import { firstOutput } from './finished-render.js';
import type { JobQueue, JobWorker } from './job-queue.js';
import { loadPlanAndAnalysis } from './render-reel.js';

export interface ExportProjectWorkerDeps {
  readonly work: WorkStore;
  readonly files: FileInspector;
  /** Optional like the subtitle maker: without one every export fails EXPORT_UNAVAILABLE. */
  readonly projectExporter?: ProjectExporter;
  /** Writes the spoken-word SRT beside the timelines; without one there is none. */
  readonly subtitleMaker?: SubtitleMaker;
}

export interface ExportProjectDeps extends ExportProjectWorkerDeps {
  readonly queue: JobQueue;
}

export interface ExportProjectRequest {
  readonly jobId: string;
  /** Also render the graphics overlay (the slow part). */
  readonly overlay: boolean;
  readonly force?: boolean;
}

function unavailable(): EngineError {
  return engineError(
    'EXPORT_UNAVAILABLE',
    'This Reelsmith engine cannot export editor projects.',
    'Update Reelsmith, or restart the server.',
  );
}

/**
 * Queues the project export of a finished render: the same render and overlay choice is the
 * same job (unless `force`). The render, its plan and its clip are checked before queueing.
 */
export async function submitExportProject(
  deps: ExportProjectDeps,
  req: ExportProjectRequest,
): Promise<Result<Job, EngineError>> {
  if (deps.projectExporter === undefined || !deps.queue.canRun('export')) {
    return err(unavailable());
  }
  const render = await deps.queue.get(req.jobId);
  const first = firstOutput(render, { jobId: req.jobId, tool: 'export_project' });
  if (!first.ok) return first;
  const planId = render?.input.planId ?? '';
  const loaded = await loadPlanAndAnalysis(deps, planId);
  if (!loaded.ok) return loaded;
  const { outputPath: reelPath, canvas, frameRate, durationMs } = first.value;
  const look = render?.input.look;
  const project: ProjectJobInput = {
    ...{ renderJobId: req.jobId, reelPath, canvas, frameRate, durationMs },
    overlay: req.overlay,
    ...(look === undefined ? {} : { look }),
  };
  const input = { planId, project };
  const key = `export:${req.jobId}:${req.overlay ? 'overlay' : 'timelines'}`;
  return ok(await deps.queue.submit({ kind: 'export', key, input, force: req.force === true }));
}

interface ExportRun {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly project: ProjectJobInput;
  readonly signal: AbortSignal;
  readonly onProgress: ProgressFn;
}

/** The spoken words as `take1.srt`; none when the plan keeps no speech or no maker is wired. */
async function writeSubtitles(
  deps: ExportProjectWorkerDeps,
  run: ExportRun,
): Promise<Result<string | undefined, EngineError>> {
  const { project } = run;
  const made = deps.subtitleMaker?.make({
    plan: run.plan,
    analysis: run.analysis,
    frameRate: project.frameRate,
    durationMs: project.durationMs,
    formats: ['srt'],
  });
  const [file] = made?.ok === true ? made.value.files : [];
  if (file === undefined) return ok(undefined);
  const path = subtitlePathFor(project.reelPath, 'srt');
  const saved = await deps.work.writeReelText(path, file.text);
  return saved.ok ? ok(path) : saved;
}

async function exportFiles(
  deps: ExportProjectWorkerDeps & { projectExporter: ProjectExporter },
  run: ExportRun,
): Promise<Result<ProjectFilesResult, EngineError>> {
  const { project, plan, analysis } = run;
  const paths = projectPathsFor(project.reelPath);
  if (project.overlay) {
    const drawn = await deps.projectExporter.renderOverlay({
      ...{ plan, analysis, canvas: project.canvas, outPath: paths.overlay },
      ...{ signal: run.signal, onProgress: run.onProgress },
      ...(project.look === undefined ? {} : { look: project.look }),
    });
    if (!drawn.ok) return drawn;
  }
  const subtitles = await writeSubtitles(deps, run);
  if (!subtitles.ok) return subtitles;
  const overlayPath = project.overlay ? { overlayPath: paths.overlay } : {};
  const { canvas, frameRate, durationMs } = project;
  const reel = { path: project.reelPath, canvas, frameRate, durationMs };
  const text = deps.projectExporter.timelines({ plan, analysis, reel, ...overlayPath });
  const fcpxml = await deps.work.writeReelText(paths.fcpxml, text.fcpxml);
  if (!fcpxml.ok) return fcpxml;
  const xmeml = await deps.work.writeReelText(paths.xmeml, text.xmeml);
  if (!xmeml.ok) return xmeml;
  const subtitlePath = subtitles.value === undefined ? {} : { subtitlePath: subtitles.value };
  return ok({ fcpxmlPath: paths.fcpxml, xmemlPath: paths.xmeml, ...overlayPath, ...subtitlePath });
}

/**
 * Writes the editor project beside the reel: the overlay first (when asked), then the SRT and
 * the two timelines, which name the overlay. Running it again rewrites the same files.
 */
export function createExportProjectWorker(deps: ExportProjectWorkerDeps): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const { projectExporter } = deps;
      const project = job.input.project;
      if (projectExporter === undefined) return err(unavailable());
      if (project === undefined) {
        return err(engineError('INTERNAL', `Export job ${job.id} has no render to export.`));
      }
      const loaded = await loadPlanAndAnalysis(deps, job.input.planId ?? '');
      if (!loaded.ok) return loaded;
      const { plan, stored } = loaded.value;
      const run = { plan, analysis: stored.analysis, project, signal, onProgress };
      const files = await exportFiles({ ...deps, projectExporter }, run);
      return files.ok ? ok<JobResult>({ project: files.value }) : files;
    },
    cleanup: async (job) => {
      const reelPath = job.input.project?.reelPath;
      if (reelPath !== undefined)
        await deps.work.removeFile(`${projectPathsFor(reelPath).overlay}.part`);
    },
  };
}
