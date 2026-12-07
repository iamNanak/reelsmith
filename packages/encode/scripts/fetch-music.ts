// Fetches CC0 music tracks on demand: downloads each original, checks its sha256, cuts and
// loudness-normalises it locally with ffmpeg, and checks the result by length and loudness.
//
//   pnpm --filter @reelsmith/encode music:fetch                 lists the catalogue
//   pnpm --filter @reelsmith/encode music:fetch <id> [<id>…]    installs those tracks
//   pnpm --filter @reelsmith/encode music:fetch --all           installs every track
//
// Saves into REELSMITH_ASSETS_DIR, else the repo's gitignored assets-cache/. Audio is never
// committed; the catalogue (packages/encode/assets/music/index.json) is.
import { join, resolve } from 'node:path';
import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import { createFolderMusicLibrary } from '../src/adapters/folder-music-library.adapter.js';
import {
  createNodeMusicFiles,
  fetchOriginalOverHttp,
} from '../src/adapters/node-music-store.adapter.js';
import { installMusicTrack, type MusicInstallDeps } from '../src/application/install-music.js';
import { findMusicTrack, type MusicCatalog } from '../src/domain/music-catalog.js';
import type { MusicTrackStatus } from '../src/ports/music-library.port.js';
import { findRepoRoot } from './repo-root.js';

// Compiled into scripts/dist, so paths come from the repo root, not from import.meta.url.
const REPO = findRepoRoot();
const fromEnv = process.env.REELSMITH_ASSETS_DIR?.trim();
const assetsDir = fromEnv ? resolve(fromEnv) : join(REPO, 'assets-cache');
const indexPath = join(REPO, 'packages', 'encode', 'assets', 'music', 'index.json');
const library = createFolderMusicLibrary({ assetsDir, indexPath });

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function row(status: MusicTrackStatus): string {
  const { track } = status;
  const bpm = [track.bpm, ...track.bpmAlternatives].map((b) => String(Math.round(b))).join('/');
  const seconds = `${String(Math.round(track.durationMs / 1000))}s`;
  const mb = `${(track.source.bytes / 1e6).toFixed(1)} MB`;
  const state = status.installed ? 'installed' : 'available';
  return `${track.id.padEnd(24)} ${state.padEnd(10)} ${bpm.padEnd(8)} ${seconds.padEnd(5)} ${mb.padStart(8)}  ${track.moods.join(', ')}`;
}

function listTracks(): void {
  const listed = library.list();
  if (!listed.ok) fail(listed.error.message);
  process.stdout.write(`Music tracks (CC0) in ${assetsDir}:\n`);
  process.stdout.write(`${listed.value.map(row).join('\n')}\n`);
  process.stdout.write(
    'Install with: pnpm --filter @reelsmith/encode music:fetch <id> [<id>…] | --all\n',
  );
}

async function installDeps(): Promise<MusicInstallDeps> {
  const [ffmpegPath, ffprobePath] = await Promise.all([
    findBinary('ffmpeg'),
    findBinary('ffprobe'),
  ]);
  if (ffmpegPath === undefined || ffprobePath === undefined) {
    fail('music:fetch needs ffmpeg and ffprobe on PATH (macOS: brew install ffmpeg).');
  }
  const files = createNodeMusicFiles();
  const runner = createNodeProcessRunner();
  return { runner, ffmpegPath, ffprobePath, fetchOriginal: fetchOriginalOverHttp, files };
}

/** Installs one track and prints one line; false when it failed. */
async function installOne(
  deps: MusicInstallDeps,
  catalog: MusicCatalog,
  id: string,
): Promise<boolean> {
  const track = findMusicTrack(catalog, id);
  if (!track.ok) {
    process.stderr.write(`unknown   ${track.error.message} ${track.error.hint ?? ''}\n`);
    return false;
  }
  const { processing } = catalog;
  const done = await installMusicTrack(deps, { track: track.value, processing, assetsDir });
  if (!done.ok) {
    process.stderr.write(`failed    ${id}: ${done.error.message} ${done.error.hint ?? ''}\n`);
    return false;
  }
  const { receipt, path } = done.value;
  const facts = `${String(receipt.durationMs)} ms, ${receipt.integratedLufs.toFixed(1)} LUFS`;
  process.stdout.write(`installed ${id} (${track.value.source.licence}, ${facts}) → ${path}\n`);
  return true;
}

async function install(catalog: MusicCatalog, ids: readonly string[]): Promise<void> {
  const deps = await installDeps();
  let failed = 0;
  for (const id of ids) {
    if (!(await installOne(deps, catalog, id))) failed += 1;
  }
  if (failed > 0) process.exit(1);
}

const args = process.argv.slice(2);
const catalog = library.catalog();
if (!catalog.ok) fail(catalog.error.message);
if (args.length === 0) {
  listTracks();
} else {
  const ids = args.includes('--all') ? catalog.value.tracks.map((t) => t.id) : args;
  await install(catalog.value, ids);
}
