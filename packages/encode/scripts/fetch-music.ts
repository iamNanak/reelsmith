// Fetches CC0 music tracks on demand, for developers: a thin wrapper over the shared asset
// store (the same path as the install_assets MCP tool). The store downloads each original
// from its source (else the pinned mirror), checks its sha256, and the music finisher cuts
// and loudness-normalises it locally with ffmpeg, then checks length and loudness.
//
//   pnpm --filter @reelsmith/encode music:fetch                 lists the catalogue
//   pnpm --filter @reelsmith/encode music:fetch <id> [<id>…]    installs those tracks
//   pnpm --filter @reelsmith/encode music:fetch --all           installs every track
//
// Saves into <assets>/music: REELSMITH_ASSETS_DIR, else the per-OS assets folder. Audio is
// never committed; the catalogue (packages/encode/assets/music/index.json) is.
import { join } from 'node:path';
import { createNodeAssetStore, defaultAssetsDir, type AssetStatus } from '@reelsmith/platform';
import { readMusicCatalog } from '../src/adapters/folder-music-library.adapter.js';
import { createMusicFinisher } from '../src/adapters/music-finisher.adapter.js';
import { MUSIC_KIND, musicAssetId, musicAssetManifest } from '../src/domain/music-assets.js';
import { findRepoRoot } from './repo-root.js';

// Compiled into scripts/dist, so paths come from the repo root, not from import.meta.url.
const indexPath = join(findRepoRoot(), 'packages', 'encode', 'assets', 'music', 'index.json');

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const catalog = readMusicCatalog(indexPath);
if (!catalog.ok) fail(catalog.error.message);
const root = defaultAssetsDir();
const store = createNodeAssetStore({
  manifests: [musicAssetManifest(catalog.value)],
  root,
  finishers: { [MUSIC_KIND]: createMusicFinisher({ catalog: catalog.value }) },
});

function row(status: AssetStatus): string {
  const size = `${(status.sizeBytes / 1e6).toFixed(1)} MB`;
  return `${status.id.padEnd(30)} ${status.state.padEnd(10)} ${size.padStart(8)}  ${status.title}`;
}

const args = process.argv.slice(2);
if (args.length === 0) {
  const listed = await store.list(MUSIC_KIND);
  process.stdout.write(`Music tracks (CC0) in ${store.dir(MUSIC_KIND)}:\n`);
  process.stdout.write(`${listed.map(row).join('\n')}\n`);
  process.stdout.write(
    'Install with: pnpm --filter @reelsmith/encode music:fetch <id> [<id>…] | --all\n',
  );
} else {
  const ids = args.includes('--all') ? catalog.value.tracks.map((t) => t.id) : args;
  const assetIds = ids.map((id) => (id.startsWith(`${MUSIC_KIND}:`) ? id : musicAssetId(id)));
  const done = await store.ensure(assetIds, {
    onProgress: (p) =>
      process.stderr.write(`\r${p.stage} ${String(p.percent)}% ${p.note ?? ''}   `),
  });
  process.stderr.write('\n');
  if (!done.ok) fail(`${done.error.code}: ${done.error.message} ${done.error.hint ?? ''}`);
  const fresh = done.value.installed.join(', ') || 'nothing new';
  process.stdout.write(`installed ${fresh} → ${store.dir(MUSIC_KIND)}\n`);
}
