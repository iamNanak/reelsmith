import { setTimeout as sleep } from 'node:timers/promises';
import { closestKey, engineError, err, ok } from '@reelsmith/schema';
import type { AssetInstaller, AssetStatus } from '../../ports/asset-installer.port.js';

const asset = (id: string, state: AssetStatus['state'], size: number): AssetStatus => ({
  id,
  kind: id.split(':')[0] ?? '',
  title: id.split(':')[1] ?? id,
  licence: id.startsWith('model:') ? 'MIT' : 'OFL-1.1',
  sourcePage: 'https://example.org',
  state,
  sizeBytes: size,
  downloadBytes: state === 'available' ? size : 0,
});

/** What the fake engine's asset store holds: a bundled and a downloadable font, two models. */
export function fakeAssets(): AssetStatus[] {
  return [
    asset('font:inter', 'bundled', 1_651_000),
    asset('font:mukta', 'available', 1_205_000),
    asset('model:blazeface-short-range', 'installed', 418_465),
    asset('model:whisper-base', 'available', 147_951_465),
  ];
}

/**
 * An in-memory asset store: ensure "downloads" in a few progress steps (`stepMs` apart) and
 * then reports the assets installed. Nothing touches the network.
 */
export function createMemoryAssetInstaller(
  start: readonly AssetStatus[] = fakeAssets(),
  stepMs = 0,
): AssetInstaller {
  const assets = new Map(start.map((a) => [a.id, a]));
  return {
    list: () => Promise.resolve([...assets.values()]),
    async ensure(ids, options = {}) {
      const unknown = ids.find((id) => !assets.has(id));
      if (unknown !== undefined) {
        const guess = closestKey(unknown, assets.keys());
        const hint = guess === undefined ? 'Call list_assets.' : `Did you mean \`${guess}\`?`;
        return err(engineError('ASSET_UNKNOWN', `There is no asset "${unknown}".`, hint));
      }
      const todo = ids.flatMap((id) => (assets.get(id)?.state === 'available' ? [id] : []));
      for (const percent of [25, 50, 75]) {
        if (options.signal?.aborted === true) return err(engineError('ABORTED', 'Cancelled.'));
        options.onProgress?.({ stage: 'download', percent });
        await sleep(stepMs);
      }
      const bytes = todo.reduce((sum, id) => sum + (assets.get(id)?.downloadBytes ?? 0), 0);
      for (const id of todo) {
        const was = assets.get(id);
        if (was !== undefined) assets.set(id, { ...was, state: 'installed', downloadBytes: 0 });
      }
      const present = ids.filter((id) => !todo.includes(id));
      return ok({ installed: todo, present, downloadedBytes: bytes });
    },
  };
}
