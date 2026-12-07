import {
  engineError,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { formatIssues } from '../domain/format-issues.js';
import type { Job } from '../domain/job.js';
import { profileIdFromName } from '../domain/profile-id.js';
import { resolveUserPath } from '../domain/resolve-user-path.js';
import type { StyleLearner } from '../ports/style-learner.port.js';
import type { FileFacts, FileInspector, WorkStore } from '../ports/work-store.port.js';
import type { JobQueue, JobWorker } from './job-queue.js';

export interface CloneDeps {
  readonly learner: StyleLearner;
  readonly files: FileInspector;
  readonly work: WorkStore;
  readonly queue: JobQueue;
  readonly homeDir: string;
}

export interface CloneRequest {
  readonly files: readonly string[];
  readonly name: string;
  readonly profileId?: string | undefined;
}

const URL_LIKE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Starts (or finds) learning a style from the user's own reels. Every path must be a local
 * file: a link is refused, never downloaded. The same files (same size and modification time),
 * name and id map to the same job, so asking again is instant.
 */
export async function submitClone(
  deps: CloneDeps,
  req: CloneRequest,
): Promise<Result<Job, EngineError>> {
  const facts = await localFiles(deps, req.files);
  if (!facts.ok) {
    return facts;
  }
  const profileId = req.profileId ?? profileIdFromName(req.name);
  const files = facts.value.map((file) => file.realPath);
  const stamps = facts.value.map(
    (f) => `${f.realPath}:${String(f.sizeBytes)}:${String(f.mtimeMs)}`,
  );
  const key = `clone:${profileId}:${req.name}:${stamps.join('|')}`;
  const existing = await deps.queue.findReusable(key);
  const stale = existing?.state === 'succeeded' && !(await profileExists(deps.work, existing));
  return ok(
    await deps.queue.submit({
      kind: 'clone',
      key,
      input: { files, name: req.name, profileId },
      force: stale,
    }),
  );
}

async function localFiles(
  deps: Pick<CloneDeps, 'files' | 'homeDir'>,
  paths: readonly string[],
): Promise<Result<FileFacts[], EngineError>> {
  const found: FileFacts[] = [];
  for (const path of paths) {
    if (URL_LIKE.test(path.trim()) && !path.trim().toLowerCase().startsWith('file://')) {
      return err(
        engineError(
          'CLONE_LOCAL_ONLY',
          `"${path}" is a link. clone_style only reads reels already on this computer; it never downloads.`,
          'Ask the user to save 3–5 of the creator’s reels locally and pass their file paths.',
        ),
      );
    }
    const resolved = resolveUserPath(path, deps.homeDir);
    const facts = resolved.ok ? await deps.files.inspect(resolved.value) : resolved;
    if (!facts.ok) {
      return facts;
    }
    found.push(facts.value);
  }
  return ok(found);
}

async function profileExists(work: WorkStore, job: Job): Promise<boolean> {
  const id = job.result?.profileId;
  return id !== undefined && (await work.loadStyleProfile(id)).ok;
}

export function createCloneWorker(deps: Pick<CloneDeps, 'learner' | 'work'>): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const { files, name, profileId } = job.input;
      if (files === undefined || name === undefined || profileId === undefined) {
        return err(engineError('INTERNAL', `Clone job ${job.id} has no files, name or id.`));
      }
      onProgress({ stage: 'measure', percent: 5 });
      const learned = await deps.learner.learn({ files, name, id: profileId, signal });
      if (!learned.ok) {
        return err(issuesError(learned.error));
      }
      await deps.work.saveStyleProfile(learned.value);
      const { warnings } = learned.value;
      return ok(warnings.length === 0 ? { profileId } : { profileId, warnings });
    },
    cleanup: () => Promise.resolve(),
  };
}

/** clone's issues as one job error: the first error's code and hint, every issue listed. */
function issuesError(issues: readonly PlanIssue[]): EngineError {
  const first = issues.find((issue) => issue.severity === 'error') ?? issues[0];
  return engineError(
    first?.code ?? 'CLONE_FAILED',
    `The style could not be learned.\n${formatIssues(issues)}`,
    first?.hint ?? 'Pass 3–5 readable local video files of the creator’s reels.',
  );
}
