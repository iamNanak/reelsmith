import { MAX_CLIP_MS } from '@reelsmith/analyze';
import {
  engineError,
  err,
  ok,
  type Analysis,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { cutFilePath, cutSpanOf } from '../domain/clip-cut.js';
import type { ClipRecord } from '../domain/clip-record.js';
import type { Job } from '../domain/job.js';
import type { ClipAnalyzer } from '../ports/clip-analyzer.port.js';
import type { ClipCutter } from '../ports/clip-cutter.port.js';
import type { ClipStore } from '../ports/clip-store.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import { loadFreshAnalysis } from './find-clips.js';
import type { JobQueue, JobWorker } from './job-queue.js';

/** True for a source plan_edit cannot take whole: its clips are cut out first. */
export function needsCut(analysis: Pick<Analysis, 'media'>): boolean {
  return analysis.media.durationMs > MAX_CLIP_MS;
}

/** A reel is at most 3 minutes (0003), so a longer clip can never become one. */
export function checkClipLength(clip: ClipRecord): Result<ClipRecord, EngineError> {
  const lengthMs = clip.endMs - clip.startMs;
  if (lengthMs <= MAX_CLIP_MS) return ok(clip);
  return err(
    engineError(
      'CLIP_TOO_LONG',
      `Clip ${clip.id} is ${(lengthMs / 1000).toFixed(0)} s; a reel is at most ${String(MAX_CLIP_MS / 1000)} s.`,
      'Pick a clip from find_clips with length "auto", "0-30s", "30-60s", "60-90s" or "90s-3m".',
    ),
  );
}

/** Starts (or finds) the cut-and-analyse job of one clip; the same clip is the same job. */
export async function submitCut(
  deps: { queue: JobQueue; work: WorkStore; files: FileInspector },
  at: { analysis: Analysis; clipId: string },
): Promise<Job> {
  const { id, media } = at.analysis;
  const key = `cut:${id}:${at.clipId}`;
  const existing = await deps.queue.findReusable(key);
  const cutId = existing?.state === 'succeeded' ? existing.result?.analysisId : undefined;
  const stale = cutId !== undefined && !(await loadFreshAnalysis(deps, cutId)).ok;
  return deps.queue.submit({
    kind: 'cut',
    key,
    input: { analysisId: id, clipId: at.clipId, clipPath: media.path },
    force: stale,
  });
}

export interface CutWorkerDeps {
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly clips: ClipStore;
  readonly analyzer: ClipAnalyzer;
  readonly cutter?: ClipCutter;
}

/** Cuts the clip (plus a second each side) out of the long source and analyses the cut file. */
export function createCutWorker(deps: CutWorkerDeps): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const found = await jobClip(deps, job);
      if (!found.ok) return found;
      const { analysis, clip, cutter } = found.value;
      onProgress({ stage: 'cut', percent: 5 });
      const span = cutSpanOf(clip, analysis.media.durationMs);
      const outPath = cutFilePath({
        workDir: deps.work.workDir,
        analysisId: analysis.id,
        clipId: clip.id,
        sourcePath: analysis.media.path,
      });
      const cut = await cutter.cut({ sourcePath: analysis.media.path, ...span, outPath, signal });
      if (!cut.ok) return cut;
      const language = analysis.transcript.language;
      const analysed = await analyseCut(deps, {
        path: cut.value.path,
        ...(language === 'und' ? {} : { language }),
        signal,
        onProgress: (p) => {
          onProgress({ stage: `cut ${p.stage}`, percent: 10 + p.percent * 0.9 });
        },
      });
      return analysed.ok ? ok({ analysisId: analysed.value, cut: cut.value }) : analysed;
    },
    cleanup: () => Promise.resolve(),
  };
}

interface JobClip {
  readonly analysis: Analysis;
  readonly clip: ClipRecord;
  readonly cutter: ClipCutter;
}

async function jobClip(deps: CutWorkerDeps, job: Job): Promise<Result<JobClip, EngineError>> {
  const { analysisId, clipId } = job.input;
  if (analysisId === undefined || clipId === undefined || deps.cutter === undefined) {
    return err(engineError('INTERNAL', `Cut job ${job.id} cannot run here.`));
  }
  const stored = await deps.work.loadAnalysis(analysisId);
  if (!stored.ok) return stored;
  const clip = (await deps.clips.loadClips(analysisId))?.clips.find((c) => c.id === clipId);
  if (clip === undefined) {
    return err(engineError('CLIP_ID_UNKNOWN', `There is no clip "${clipId}" for ${analysisId}.`));
  }
  const fits = checkClipLength(clip);
  if (!fits.ok) return fits;
  return ok({ analysis: stored.value.analysis, clip, cutter: deps.cutter });
}

/** The cut file's own analysis (masks, face track and all), saved like any other. */
async function analyseCut(
  deps: CutWorkerDeps,
  req: {
    path: string;
    language?: string;
    signal: AbortSignal;
    onProgress: (p: { stage: string; percent: number }) => void;
  },
): Promise<Result<string, EngineError>> {
  const result = await deps.analyzer.analyze({ ...req, workDir: deps.work.workDir });
  if (!result.ok) return result;
  const facts = await deps.files.inspect(req.path);
  if (!facts.ok) return facts;
  const stamp = { sizeBytes: facts.value.sizeBytes, mtimeMs: facts.value.mtimeMs };
  await deps.work.saveAnalysis({ analysis: result.value, stamp });
  return ok(result.value.id);
}
