import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { findClipCandidates, type SkippedRepeat } from '../domain/clip-candidates.js';
import type { ClipLength } from '../domain/clip-lengths.js';
import { mergeClips, recordOf, shotsIn, type ClipRecord } from '../domain/clip-record.js';
import { topicKeywords } from '../domain/clip-topic.js';
import type { Job } from '../domain/job.js';
import type { ViralityWeights } from '../domain/virality.js';
import type { ClipStore } from '../ports/clip-store.port.js';
import type { SceneShot, ShotScanner } from '../ports/shot-scanner.port.js';
import type { FileInspector, StoredAnalysis, WorkStore } from '../ports/work-store.port.js';
import { checkClipFresh } from './clip-freshness.js';
import type { JobQueue, JobWorker } from './job-queue.js';

export interface FindClipsDeps {
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly clips: ClipStore;
  readonly queue: JobQueue;
  /** Without one, clips are found from the words alone and have no scenes. */
  readonly shotScanner?: ShotScanner;
}

export interface FindClipsRequest {
  readonly analysisId: string;
  readonly prompt?: string;
  readonly length: ClipLength;
  readonly maxClips: number;
  readonly weights?: ViralityWeights;
  readonly allowOverlap?: boolean;
}

export interface FoundClips {
  readonly clips: readonly ClipRecord[];
  /** Spans skipped for saying nearly the same words as a picked clip. */
  readonly duplicates: readonly SkippedRepeat[];
  readonly considered: number;
  readonly keywords: readonly string[];
  readonly topicUnheard: boolean;
  readonly shots: readonly SceneShot[];
  readonly durationMs: number;
}

/** The analysis, checked against the clip on disk (word times only fit that exact file). */
export async function loadFreshAnalysis(
  deps: Pick<FindClipsDeps, 'work' | 'files'>,
  analysisId: string,
): Promise<Result<StoredAnalysis, EngineError>> {
  const stored = await deps.work.loadAnalysis(analysisId);
  if (!stored.ok) return stored;
  const fresh = await checkClipFresh(deps.files, stored.value);
  return fresh.ok ? stored : fresh;
}

/** Starts (or finds) the shot scan of an analysed clip; the same analysis is the same job. */
export async function submitShots(deps: FindClipsDeps, stored: StoredAnalysis): Promise<Job> {
  const { id, media } = stored.analysis;
  return deps.queue.submit({
    kind: 'shots',
    key: `shots:${id}`,
    input: { clipPath: media.path, analysisId: id },
  });
}

export function createShotsWorker(deps: Pick<FindClipsDeps, 'work' | 'shotScanner'>): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const { analysisId, clipPath } = job.input;
      const scanner = deps.shotScanner;
      if (analysisId === undefined || clipPath === undefined || scanner === undefined) {
        return err(engineError('INTERNAL', `Shots job ${job.id} cannot run here.`));
      }
      const stored = await deps.work.loadAnalysis(analysisId);
      if (!stored.ok) return stored;
      onProgress({ stage: 'shots', percent: 10 });
      const shots = await scanner.scan({
        clipPath,
        analysisId,
        durationMs: stored.value.analysis.media.durationMs,
        onProgress,
        signal,
      });
      return shots.ok ? ok({ analysisId, shotCount: shots.value.length }) : shots;
    },
    cleanup: () => Promise.resolve(),
  };
}

/** Finds, scores and saves the clips (keeping the agent's notes on clips found before). */
export async function findClips(
  deps: Pick<FindClipsDeps, 'clips'>,
  at: { stored: StoredAnalysis; shots: readonly SceneShot[]; req: FindClipsRequest },
): Promise<FoundClips> {
  const { analysis } = at.stored;
  const { req } = at;
  const keywords = topicKeywords(req.prompt);
  const found = findClipCandidates(
    {
      words: analysis.transcript.words,
      speech: analysis.speech,
      durationMs: analysis.media.durationMs,
    },
    {
      length: req.length,
      maxClips: req.maxClips,
      keywords,
      ...(req.weights === undefined ? {} : { weights: req.weights }),
      ...(req.allowOverlap === undefined ? {} : { allowOverlap: req.allowOverlap }),
    },
  );
  const records = found.clips.map((clip) =>
    recordOf(clip, { length: req.length, prompt: req.prompt, shots: shotsIn(at.shots, clip) }),
  );
  const saved = await deps.clips.loadClips(analysis.id);
  const merged = mergeClips(saved?.clips ?? [], records);
  await deps.clips.saveClips(analysis.id, { version: 1, clips: merged });
  const byId = new Map(merged.map((clip) => [clip.id, clip]));
  return {
    clips: records.map((clip) => byId.get(clip.id) ?? clip),
    duplicates: found.duplicates,
    considered: found.considered,
    keywords,
    topicUnheard: found.topicUnheard,
    shots: at.shots,
    durationMs: analysis.media.durationMs,
  };
}
