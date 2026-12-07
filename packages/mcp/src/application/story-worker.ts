import {
  asStoryAnalysis,
  buildStoryAnalysis,
  MAX_CLIP_MS,
  paceScript,
  scriptLanguage,
  STORY_LEAD_IN_MS,
  STORY_TAIL_MS,
  storyMediaInfo,
} from '@reelsmith/analyze';
import {
  engineError,
  err,
  ok,
  type Analysis,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import type { Job, JobResult, StoryJobInput } from '../domain/job.js';
import { joinPath } from '../domain/resolve-user-path.js';
import { STORY_FRAME_RATE } from '../domain/story.js';
import type { Backdrop, BackdropMaker, BackdropRequest } from '../ports/backdrop-maker.port.js';
import type { ClipAnalyzer, ProgressFn } from '../ports/clip-analyzer.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { FileInspector, WorkStore } from '../ports/work-store.port.js';
import type { JobWorker } from './job-queue.js';

export interface StoryWorkerDeps {
  readonly backdrops: BackdropMaker;
  readonly analyzer: ClipAnalyzer;
  readonly files: FileInspector;
  readonly work: WorkStore;
  readonly clock: Clock;
}

interface RunContext {
  readonly deps: StoryWorkerDeps;
  readonly story: StoryJobInput;
  readonly signal: AbortSignal;
  readonly onProgress: ProgressFn;
}

/** `<work>/<storyId>/<fileName>`: the backdrop sits with the story's own files. */
export function backdropPath(workDir: string, story: StoryJobInput): string {
  return joinPath(workDir, story.storyId, story.fileName);
}

/**
 * Story job: draws the backdrop, then times the words — from the reading pace, or from the
 * user's voiceover through the normal analyzer (whisper word timings) — and saves the result
 * as an ordinary analysis, so plan_edit and render take its analysisId like any clip's.
 */
export function createStoryWorker(deps: StoryWorkerDeps): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const story = job.input.story;
      if (story === undefined) {
        return err(engineError('INTERNAL', `Story job ${job.id} has no script.`));
      }
      const ctx = { deps, story, signal, onProgress };
      const analysis = story.voiceoverPath === undefined ? await paced(ctx) : await voiced(ctx);
      return analysis.ok ? saved(deps, analysis.value) : analysis;
    },
    cleanup: (job: Job) => removePart(deps.work, job),
  };
}

async function paced(ctx: RunContext): Promise<Result<Analysis, EngineError>> {
  const { story, deps } = ctx;
  const timed = paceScript(story.script, story.wpm === undefined ? {} : { wpm: story.wpm });
  if (!timed.ok) {
    return timed;
  }
  const length = { kind: 'fixed', durationMs: timed.value.durationMs } as const;
  const made = await makeBackdrop(ctx, length, (percent) => percent * 0.95);
  if (!made.ok) {
    return made;
  }
  const media = storyMediaInfo({
    ...made.value,
    sha256: await deps.files.sha256(made.value.path),
    sizeBytes: await fileSize(deps.files, made.value.path),
  });
  const createdAt = deps.clock.isoNow();
  return ok(buildStoryAnalysis({ id: story.storyId, createdAt, media, paced: timed.value }));
}

async function voiced(ctx: RunContext): Promise<Result<Analysis, EngineError>> {
  const { story, deps } = ctx;
  const path = story.voiceoverPath ?? '';
  const length = { kind: 'voiceover', path, leadInMs: STORY_LEAD_IN_MS, tailMs: STORY_TAIL_MS };
  const made = await makeBackdrop(ctx, length as BackdropRequest['length'], (p) => p * 0.3);
  if (!made.ok) {
    return made;
  }
  const language = scriptLanguage(story.script);
  const analysed = await deps.analyzer.analyze({
    path: made.value.path,
    workDir: deps.work.workDir,
    ...(language === 'hi' ? { language } : {}),
    onProgress: scaled(ctx.onProgress, (percent) => 30 + percent * 0.7),
    signal: ctx.signal,
  });
  return analysed.ok ? ok(asStoryAnalysis(analysed.value)) : analysed;
}

function makeBackdrop(
  ctx: RunContext,
  length: BackdropRequest['length'],
  scale: (percent: number) => number,
): Promise<Result<Backdrop, EngineError>> {
  return ctx.deps.backdrops.make({
    outPath: backdropPath(ctx.deps.work.workDir, ctx.story),
    colors: ctx.story.colors,
    frameRate: STORY_FRAME_RATE,
    length,
    maxDurationMs: MAX_CLIP_MS,
    onProgress: scaled(ctx.onProgress, scale),
    signal: ctx.signal,
  });
}

/** The job's progress across its stages: each stage's 0–100 % mapped onto its share. */
function scaled(onProgress: ProgressFn, scale: (percent: number) => number): ProgressFn {
  return (p) => {
    onProgress({ ...p, percent: scale(p.percent) });
  };
}

async function fileSize(files: FileInspector, path: string): Promise<number> {
  const facts = await files.inspect(path);
  return facts.ok ? facts.value.sizeBytes : 0;
}

/** Saves the analysis with the backdrop's stamp, so freshness checks work as for clips. */
async function saved(
  deps: StoryWorkerDeps,
  analysis: Analysis,
): Promise<Result<JobResult, EngineError>> {
  const facts = await deps.files.inspect(analysis.media.path);
  if (!facts.ok) {
    return facts;
  }
  const stamp = { sizeBytes: facts.value.sizeBytes, mtimeMs: facts.value.mtimeMs };
  await deps.work.saveAnalysis({ analysis, stamp });
  return ok({ analysisId: analysis.id });
}

async function removePart(work: WorkStore, job: Job): Promise<void> {
  const story = job.input.story;
  if (story !== undefined) {
    await work.removeFile(`${backdropPath(work.workDir, story)}.part`);
  }
}
