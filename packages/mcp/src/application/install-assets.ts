import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { selectAssets, type InstallSelection } from '../domain/asset-refs.js';
import type { Job } from '../domain/job.js';
import type { AssetInstaller, AssetStatus } from '../ports/asset-installer.port.js';
import type { JobQueue, JobWorker } from './job-queue.js';

export interface InstallDeps {
  readonly installer: AssetInstaller;
  readonly queue: JobQueue;
}

export interface InstallPlan {
  /** Every asset asked for, with its state when asked. */
  readonly assets: readonly AssetStatus[];
  /** The download job; absent when everything was already there. */
  readonly job?: Job;
}

function unknownAsset(id: string, known: readonly AssetStatus[]): EngineError {
  const guess = closestKey(
    id,
    known.map((asset) => asset.id),
  );
  return engineError(
    'ASSET_UNKNOWN',
    `There is no asset "${id}".`,
    guess === undefined ? 'Call list_assets for every id.' : `Did you mean \`${guess}\`?`,
  );
}

function lookUp(ids: readonly string[], statuses: readonly AssetStatus[]) {
  const found: AssetStatus[] = [];
  for (const id of new Set(ids)) {
    const status = statuses.find((asset) => asset.id === id);
    if (status === undefined) return err(unknownAsset(id, statuses));
    found.push(status);
  }
  return ok(found);
}

/**
 * Starts (or finds) the download of the assets asked for that are not installed. The same set
 * of ids maps to the same job, so asking again while it runs is instant; a finished job whose
 * files are gone again is redone.
 */
export async function submitInstall(
  deps: InstallDeps,
  selection: InstallSelection,
): Promise<Result<InstallPlan, EngineError>> {
  const statuses = await deps.installer.list();
  const ids = selectAssets(selection, statuses);
  if (!ids.ok) return ids;
  const assets = lookUp(ids.value, statuses);
  if (!assets.ok) return assets;
  const todo = assets.value.filter((asset) => asset.state === 'available').map((a) => a.id);
  if (todo.length === 0) return ok({ assets: assets.value });
  const key = `install:${[...todo].sort().join(',')}`;
  const existing = await deps.queue.findReusable(key);
  const job = await deps.queue.submit({
    kind: 'install',
    key,
    input: { assetIds: todo },
    force: existing?.state === 'succeeded',
  });
  return ok({ assets: assets.value, job });
}

/** Downloads through the asset store; a cancelled job keeps its partial files for a resume. */
export function createInstallWorker(deps: Pick<InstallDeps, 'installer'>): JobWorker {
  return {
    prepare: () => Promise.resolve(ok([])),
    run: async (job, { signal, onProgress }) => {
      const ids = job.input.assetIds;
      if (ids === undefined) {
        return err(engineError('INTERNAL', `Install job ${job.id} has no asset ids.`));
      }
      const done = await deps.installer.ensure(ids, { signal, onProgress });
      if (!done.ok) return done;
      const installed = [...done.value.installed, ...done.value.present];
      return ok({ installed, downloadedBytes: done.value.downloadedBytes });
    },
    cleanup: () => Promise.resolve(),
  };
}
