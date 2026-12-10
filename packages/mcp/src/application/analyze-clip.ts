import { DEFAULT_SETTINGS } from '@reelsmith/analyze';
import {
  engineError,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { Job } from '../domain/job.js';
import { resolveUserPath } from '../domain/resolve-user-path.js';
import type { ClipAnalyzer } from '../ports/clip-analyzer.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import type { JobQueue, JobWorker } from './job-queue.js';

export interface AnalyzeDeps {
  readonly analyzer: ClipAnalyzer;
  readonly files: FileInspector;
  readonly work: WorkStore;
  readonly queue: JobQueue;
  readonly homeDir: string;
}

/**
 * Starts (or finds) the analysis of a clip. The same file (same real path, size and
 * modification time) and language map to the same job, so asking twice is free.
 */
export async function submitAnalyze(
  deps: AnalyzeDeps,
  req: { clipPath: string; language?: string | undefined },
): Promise<Result<Job, EngineError>> {
  const resolved = resolveUserPath(req.clipPath, deps.homeDir);
  if (!resolved.ok) {
    return resolved;
  }
  const facts = await deps.files.inspect(resolved.value);
  if (!facts.ok) {
    return facts;
  }
  const { realPath, sizeBytes, mtimeMs } = facts.value;
  const language = req.language ?? 'auto';
  // The pipeline version is in the key, so a new analyze pipeline re-runs each clip once.
  const version = `v${String(DEFAULT_SETTINGS.pipelineVersion)}`;
  const key = `clip:${version}:${realPath}:${String(sizeBytes)}:${String(mtimeMs)}:${language}`;
  const input = language === 'auto' ? { clipPath: realPath } : { clipPath: realPath, language };
  const existing = await deps.queue.findReusable(key);
  const stale = existing?.state === 'succeeded' && !(await analysisExists(deps.work, existing));
  return ok(await deps.queue.submit({ kind: 'analyze', key, input, force: stale }));
}

async function analysisExists(work: WorkStore, job: Job): Promise<boolean> {
  const id = job.result?.analysisId;
  return id !== undefined && (await work.loadAnalysis(id)).ok;
}

export function createAnalyzeWorker(deps: Omit<AnalyzeDeps, 'queue' | 'homeDir'>): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const path = job.input.clipPath;
      if (path === undefined) {
        return err(engineError('INTERNAL', `Analyze job ${job.id} has no clip path.`));
      }
      const language = job.input.language;
      const warnings: PlanIssue[] = [];
      const onWarning = (warning: EngineError): void => {
        warnings.push(warningIssue(warning));
      };
      const request = { path, workDir: deps.work.workDir, onProgress, onWarning, signal };
      const result = await deps.analyzer.analyze(
        language === undefined ? request : { ...request, language },
      );
      if (!result.ok) {
        return result;
      }
      const facts = await deps.files.inspect(path);
      if (!facts.ok) {
        return facts;
      }
      const stamp = { sizeBytes: facts.value.sizeBytes, mtimeMs: facts.value.mtimeMs };
      await deps.work.saveAnalysis({ analysis: result.value, stamp });
      return ok(
        warnings.length === 0
          ? { analysisId: result.value.id }
          : { analysisId: result.value.id, warnings },
      );
    },
    cleanup: () => Promise.resolve(),
  };
}

function warningIssue(warning: EngineError): PlanIssue {
  const issue: PlanIssue = {
    severity: 'warning',
    code: warning.code,
    path: '',
    message: warning.message,
  };
  return warning.hint === undefined ? issue : { ...issue, hint: warning.hint };
}
