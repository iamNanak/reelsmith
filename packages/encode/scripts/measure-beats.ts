// Measures where each installed catalogue track's beats fall, for developers: decodes the
// processed file (<assets>/music/<id>.flac) to mono PCM with ffmpeg, refines the tempo near the
// catalogue's bpm and finds the first beat with @reelsmith/clone's measureBeatGrid (onset
// envelope plus a comb; no model, no Python), then writes `firstBeatMs`, `beatStrength` (and
// the confirmed bpm) into packages/encode/assets/music/index.json. Install the tracks first
// (music:fetch).
//
//   pnpm --filter @reelsmith/encode music:beats [<id>…]     every installed track, or these
//
// Reads <assets> from REELSMITH_ASSETS_DIR, else the per-OS assets folder. Run prettier on
// the index after.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measureBeatGrid, type BeatGrid } from '@reelsmith/clone';
import { defaultAssetsDir } from '@reelsmith/platform';
import { findRepoRoot } from './repo-root.js';

const SAMPLE_RATE = 22_050;
/** 128 samples at 22.05 kHz: 5.8 ms envelope frames. */
const HOP = 128;
/** A refined tempo this close to the catalogue's is the same tempo; keep the catalogue's. */
const SAME_BPM = 0.05;
/** How far from the catalogue's bpm to look (±6 %: one track was 3 % off). */
const SEARCH = 0.06;
/** Below this the track has no clear grid: keep its bpm (src/domain/music-beats.ts has it too). */
const CLEAR_GRID = 1.3;

type Track = Record<string, unknown> & { id: string; bpm: number };

const indexPath = join(findRepoRoot(), 'packages', 'encode', 'assets', 'music', 'index.json');
const musicDir = join(defaultAssetsDir(), 'music');

function decode(path: string): Float32Array {
  const args = ['-hide_banner', '-nostdin', '-v', 'error', '-i', path, '-map', '0:a:0'];
  args.push('-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', '-');
  const bytes = execFileSync(process.env['FFMPEG'] ?? 'ffmpeg', args, { maxBuffer: 1 << 29 });
  // Copy so the floats start on a 4-byte boundary.
  return new Float32Array(new Uint8Array(bytes).buffer, 0, Math.floor(bytes.length / 4));
}

/** The track with `firstBeatMs` and `beatStrength` after `tempoConfidence`, in index order. */
function withGrid(track: Track, grid: BeatGrid): Track {
  const bpm = Math.abs(grid.bpm - track.bpm) < SAME_BPM ? track.bpm : grid.bpm;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(track)) {
    if (key === 'firstBeatMs' || key === 'beatStrength') continue;
    out[key] = key === 'bpm' ? bpm : value;
    if (key === 'tempoConfidence') {
      out['firstBeatMs'] = grid.firstBeatMs;
      out['beatStrength'] = grid.strength;
    }
  }
  return out as Track;
}

function measure(track: Track): Track {
  const path = join(musicDir, `${track.id}.flac`);
  if (!existsSync(path)) {
    process.stdout.write(`${track.id.padEnd(26)} not installed, skipped\n`);
    return track;
  }
  const pcm = { samples: decode(path), sampleRate: SAMPLE_RATE };
  const found = measureBeatGrid(pcm, { bpm: track.bpm, hop: HOP, searchFraction: SEARCH });
  const grid =
    found !== undefined && found.strength < CLEAR_GRID
      ? measureBeatGrid(pcm, { bpm: track.bpm, hop: HOP, searchFraction: 0 })
      : found;
  if (grid === undefined) {
    process.stdout.write(`${track.id.padEnd(26)} silent, skipped\n`);
    return track;
  }
  const line = `${track.id.padEnd(26)} bpm ${String(track.bpm).padStart(6)} → ${grid.bpm.toFixed(2)}  first beat ${String(grid.firstBeatMs).padStart(4)} ms  strength ${grid.strength.toFixed(2)}`;
  process.stdout.write(`${line}\n`);
  return withGrid(track, grid);
}

const index = JSON.parse(readFileSync(indexPath, 'utf8')) as { tracks: Track[] };
const only = new Set(process.argv.slice(2));
index.tracks = index.tracks.map((track) =>
  only.size === 0 || only.has(track.id) ? measure(track) : track,
);
writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);
process.stdout.write(`wrote ${indexPath}\n`);
