import { join } from 'node:path';
import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { ASSET_ABORTED, notInstalled, unknownAsset } from '../domain/asset-errors.js';
import {
  checkManifest,
  downloadBytes,
  formatBytes,
  installedBytes,
  type AssetEntry,
  type AssetKind,
  type AssetManifest,
} from '../domain/asset-manifest.js';
import type {
  AssetFinisher,
  AssetState,
  AssetStatus,
  AssetStore,
  EnsureOptions,
  EnsureReport,
} from '../ports/asset-store.port.js';
import { defaultAssetsDir } from './asset-dirs.adapter.js';
import { installEntry, missingFiles } from './asset-install.adapter.js';
import { withFileLock, type FileLockOptions } from './file-lock.adapter.js';
import { createNodeHttpClient, type HttpClient } from './http-get.adapter.js';

export interface NodeAssetStoreOptions {
  readonly manifests: readonly AssetManifest[];
  /** Defaults to `defaultAssetsDir()` (REELSMITH_ASSETS_DIR or the per-OS folder). */
  readonly root?: string;
  /** A folder per kind instead of `<root>/<manifest.dir>`, e.g. `{ model: REELSMITH_MODELS_DIR }`. */
  readonly dirs?: Readonly<Record<AssetKind, string>>;
  /** Defaults to Node's http/https with the environment's proxy. */
  readonly http?: HttpClient;
  readonly lock?: Pick<FileLockOptions, 'staleMs' | 'pollMs'>;
  /** Post-download steps per kind (music's processing); see AssetFinisher. */
  readonly finishers?: Readonly<Record<AssetKind, AssetFinisher>>;
}

interface Known {
  readonly entry: AssetEntry;
  readonly manifest: AssetManifest;
}

/** Lock file names stay valid on Windows (no `:`). */
const lockName = (id: string) => `${id.replace(/[^a-z0-9._-]/gi, '_')}.lock`;

class NodeAssetStore implements AssetStore {
  private readonly known = new Map<string, Known>();
  private readonly root: string;
  private readonly http: HttpClient;

  constructor(private readonly options: NodeAssetStoreOptions) {
    for (const manifest of options.manifests) {
      const checked = checkManifest(manifest);
      if (!checked.ok) throw new Error(checked.error.message);
      for (const entry of manifest.entries) this.known.set(entry.id, { entry, manifest });
    }
    this.root = options.root ?? defaultAssetsDir();
    this.http = options.http ?? createNodeHttpClient();
  }

  dir(kind: AssetKind): string {
    const manifest = this.options.manifests.find((candidate) => candidate.kind === kind);
    return this.options.dirs?.[kind] ?? join(this.root, manifest?.dir ?? kind);
  }

  async list(kind?: AssetKind): Promise<AssetStatus[]> {
    const wanted = [...this.known.values()].filter(
      (k) => kind === undefined || k.entry.kind === kind,
    );
    return Promise.all(wanted.map((known) => this.status(known)));
  }

  async path(id: string, file?: string): Promise<Result<string, EngineError>> {
    const known = this.lookup(id);
    if (!known.ok) return known;
    const { entry, manifest } = known.value;
    const wanted = file === undefined ? entry.files[0] : entry.files.find((f) => f.path === file);
    if (wanted === undefined) return err(unknownAsset(`${id}/${file ?? ''}`, []));
    if (entry.bundled === true) return ok(join(manifest.bundledDir ?? '', wanted.path));
    const missing = await missingFiles({ ...entry, files: [wanted] }, this.dir(entry.kind));
    return missing.length === 0
      ? ok(join(this.dir(entry.kind), wanted.path))
      : err(notInstalled([entry]));
  }

  async ensure(
    ids: readonly string[],
    options: EnsureOptions = {},
  ): Promise<Result<EnsureReport, EngineError>> {
    const resolved = this.lookupAll(ids);
    if (!resolved.ok) return resolved;
    const statuses = await Promise.all(resolved.value.map((known) => this.status(known)));
    const todo = resolved.value.filter((_, i) => statuses[i]?.state === 'available');
    const present = resolved.value.filter((k) => !todo.includes(k)).map((k) => k.entry.id);
    const progress = tracker(
      todo.map((k) => k.entry),
      options,
    );
    const installed: string[] = [];
    for (const { entry } of todo) {
      const done = await this.installLocked(entry, { ...options, onBytes: progress.add });
      if (!done.ok) return done;
      installed.push(entry.id);
    }
    return ok({ installed, present, downloadedBytes: progress.bytes() });
  }

  private async installLocked(
    entry: AssetEntry,
    options: EnsureOptions & { onBytes: (bytes: number) => void },
  ): Promise<Result<void, EngineError>> {
    const dir = this.dir(entry.kind);
    const lockPath = join(dir, '.locks', lockName(entry.id));
    const ctx = { http: this.http, dir, signal: options.signal, onBytes: options.onBytes };
    // Whoever held the lock may have installed it already; then nothing is fetched or redone.
    const work = async (): Promise<Result<void, EngineError>> => {
      const finisher = this.options.finishers?.[entry.kind];
      if (finisher !== undefined && (await finisher.isFinished(entry, dir))) return ok(undefined);
      const fetched = await installEntry(entry, ctx);
      if (!fetched.ok || finisher === undefined) return fetched;
      options.onProgress?.({ stage: 'process', percent: 99, note: entry.title });
      return finisher.finish(entry, { dir, signal: options.signal });
    };
    const held = await withFileLock(lockPath, work, {
      ...this.options.lock,
      signal: options.signal,
    });
    return held?.value ?? err(ASSET_ABORTED);
  }

  private async status({ entry }: Known): Promise<AssetStatus> {
    const missing = entry.bundled === true ? [] : await missingFiles(entry, this.dir(entry.kind));
    const state = await this.stateOf(entry, missing.length === 0);
    return {
      id: entry.id,
      kind: entry.kind,
      title: entry.title,
      licence: entry.licence,
      sourcePage: entry.sourcePage,
      state,
      sizeBytes: installedBytes(entry),
      downloadBytes: state === 'available' ? downloadBytes({ ...entry, files: missing }) : 0,
    };
  }

  /** A kind with a finisher is installed once finished, whether its downloads are kept or not. */
  private async stateOf(entry: AssetEntry, downloaded: boolean): Promise<AssetState> {
    if (entry.bundled === true) return 'bundled';
    const finisher = this.options.finishers?.[entry.kind];
    if (finisher === undefined) return downloaded ? 'installed' : 'available';
    return (await finisher.isFinished(entry, this.dir(entry.kind))) ? 'installed' : 'available';
  }

  private lookup(id: string): Result<Known, EngineError> {
    const known = this.known.get(id);
    return known === undefined ? err(unknownAsset(id, [...this.known.keys()])) : ok(known);
  }

  private lookupAll(ids: readonly string[]): Result<Known[], EngineError> {
    const found: Known[] = [];
    for (const id of new Set(ids)) {
      const known = this.lookup(id);
      if (!known.ok) return known;
      found.push(known.value);
    }
    return ok(found);
  }
}

/** Download progress over every byte this ensure fetches, reported on each whole percent. */
function tracker(entries: readonly AssetEntry[], options: EnsureOptions) {
  const total = entries.reduce((sum, entry) => sum + downloadBytes(entry), 0);
  let received = 0;
  let reported = -1;
  return {
    bytes: () => received,
    add: (bytes: number) => {
      received += bytes;
      const percent = total === 0 ? 100 : Math.min(99, Math.floor((received / total) * 100));
      if (percent === reported) return;
      reported = percent;
      const note = `${formatBytes(received)} of ${formatBytes(total)}`;
      options.onProgress?.({ stage: 'download', percent, note });
    },
  };
}

/** The asset store on the local disk, downloading over HTTP(S). */
export function createNodeAssetStore(options: NodeAssetStoreOptions): AssetStore {
  return new NodeAssetStore(options);
}
