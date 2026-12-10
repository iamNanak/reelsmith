// Builds the bundled sound-effect kit, for developers: takes each CC0 sound in sfx-kit.ts from
// a local checkout of Barty-Bart/motion-graphics, peak-normalises it to −1 dBFS as 48 kHz mono
// 16-bit WAV, measures it, and writes assets/sfx/index.json and assets/sfx/PROVENANCE.md.
//
//   git clone --depth 1 https://github.com/Barty-Bart/motion-graphics <dir>
//   pnpm --filter @reelsmith/encode sfx:import <dir> [path/to/ffmpeg]
//
// The checkout must be at UPSTREAM.commit; each source file's sha256 goes in the index. Run
// prettier on assets/sfx after.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { activeLoudness } from '../src/domain/k-loudness.js';
import { findRepoRoot } from './repo-root.js';
import { ALIASES, CC0_URL, CHECKED, KIT, UPSTREAM, type KitSound } from './sfx-kit.js';

const SAMPLE_RATE = 48_000;
const PEAK_DB = -1;
const MONO = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono';
const dir = join(findRepoRoot(), 'packages', 'encode', 'assets', 'sfx');

interface Measured {
  readonly durationMs: number;
  /** Where the sound is loudest (10 ms RMS): a whoosh's swell, an impact's hit. */
  readonly peakAtMs: number;
  readonly peakDb: number;
  readonly mixPeakDb: number;
  readonly loudnessLufs: number;
  /** K-weighted loudness of the active part as it plays in the stereo mix, LUFS. */
  readonly activeLufs: number;
}

/** ffmpeg writes filter stats (astats, ebur128) to stderr; returns it. */
function stats(bin: string, input: string, chain: string): string {
  const args = ['-hide_banner', '-nostdin', '-nostats', '-i', input, '-af', chain];
  const result = spawnSync(bin, [...args, '-f', 'null', '-'], {
    encoding: 'utf8',
    maxBuffer: 1 << 24,
  });
  if (result.status !== 0) throw new Error(`ffmpeg failed on ${input}: ${result.stderr}`);
  return result.stderr;
}

function peakOf(text: string): number {
  const values = [...text.matchAll(/Peak level dB: (-?[\d.]+|-inf)/g)].map((m) =>
    m[1] === '-inf' ? -Infinity : Number(m[1]),
  );
  if (values.length === 0) throw new Error('no astats peak in ffmpeg output');
  return Math.max(...values);
}

function momentaryMax(text: string): number {
  const values = [...text.matchAll(/ M:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]));
  return Math.max(...values);
}

const round = (x: number, places = 2): number => Number(x.toFixed(places));

/** Centre of the loudest 10 ms window of a 16-bit mono WAV written by transcode(). */
function loudestMs(wav: Buffer): number {
  const size = SAMPLE_RATE / 100;
  let best = { at: 0, energy: -1 };
  for (let start = 44; start + size * 2 <= wav.length; start += size * 2) {
    let energy = 0;
    for (let k = 0; k < size; k += 1) energy += wav.readInt16LE(start + k * 2) ** 2;
    if (energy > best.energy) best = { at: (start - 44) / 2, energy };
  }
  return Math.round(((best.at + size / 2) * 1000) / SAMPLE_RATE);
}

/** The 16-bit mono WAV as one channel of the mix: upmixed to stereo, −3 dB. */
function mixChannel(wav: Buffer): Float32Array {
  const out = new Float32Array((wav.length - 44) / 2);
  for (let i = 0; i < out.length; i += 1)
    out[i] = (wav.readInt16LE(44 + i * 2) / 32768) * Math.SQRT1_2;
  return out;
}

function measure(bin: string, path: string): Measured {
  const wav = readFileSync(path);
  const samples = (wav.length - 44) / 2;
  const peakDb = peakOf(stats(bin, path, 'astats=measure_perchannel=none'));
  // The reel mix upmixes a mono sound to stereo (−3 dB a channel); levels are set on that.
  const mix = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,astats';
  const mixPeakDb = peakOf(stats(bin, path, mix));
  const loud = stats(bin, path, 'apad=pad_dur=0.5,ebur128=framelog=info');
  return {
    durationMs: Math.round((samples * 1000) / SAMPLE_RATE),
    peakAtMs: loudestMs(wav),
    peakDb: round(peakDb),
    mixPeakDb: round(mixPeakDb),
    loudnessLufs: round(momentaryMax(loud), 1),
    activeLufs: round(activeLoudness(mixChannel(wav)), 1),
  };
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Mono 48 kHz, peak-normalised to PEAK_DB, metadata stripped so the bytes are reproducible. */
function transcode(bin: string, src: string, out: string): void {
  const before = peakOf(stats(bin, src, `${MONO},astats`));
  const gain = round(PEAK_DB - before, 3);
  const chain = `${MONO},volume=${String(gain)}dB`;
  const args = ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', src, '-af', chain];
  execFileSync(bin, [...args, '-c:a', 'pcm_s16le', '-map_metadata', '-1', '-bitexact', out]);
}

function proof(sound: KitSound): string {
  return sound.author === 'Kenney'
    ? `Kenney pack page lists "License: Creative Commons CC0" (${CC0_URL}), checked ${CHECKED}.`
    : `Freesound page links its licence to ${CC0_URL} ("Creative Commons 0"), checked ${CHECKED}; the file is Freesound's HQ preview.`;
}

function entryOf(bin: string, upstream: string, sound: KitSound): Record<string, unknown> {
  const src = join(upstream, UPSTREAM.folder, sound.src);
  const file = `${sound.id}.wav`;
  transcode(bin, src, join(dir, file));
  return {
    id: sound.id,
    file,
    title: sound.title,
    category: sound.category,
    ...measure(bin, join(dir, file)),
    license: 'CC0-1.0',
    author: sound.author,
    source: {
      pageUrl: sound.pageUrl,
      licenceUrl: CC0_URL,
      licenceProof: proof(sound),
      upstream: `${UPSTREAM.repo}/blob/${UPSTREAM.commit}/${UPSTREAM.folder}/${sound.src}`,
      upstreamSha256: sha256(src),
      retrieved: CHECKED,
    },
  };
}

function aliasEntries(entries: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return Object.entries(ALIASES).map(([id, target]) => {
    const entry = entries.find((e) => e['id'] === target);
    if (entry === undefined) throw new Error(`alias ${id} → unknown ${target}`);
    return { ...entry, id, aliasOf: target, title: `${String(entry['title'])} (old id)` };
  });
}

function provenance(entries: readonly Record<string, unknown>[]): string {
  const head = [
    '# Sound effects: provenance',
    '',
    `Every file here is CC0-1.0 (${CC0_URL}). Taken from ${UPSTREAM.repo} at`,
    `\`${UPSTREAM.commit}\` (\`${UPSTREAM.folder}\`), whose sounds are Kenney packs and`,
    `Freesound CC0 sounds; each licence was re-checked on its own page on ${CHECKED}.`,
    'Changes: mixed to mono, resampled to 48 kHz, peak-normalised to −1 dBFS, 16-bit WAV.',
    'Generated by `scripts/import-sfx.ts`; do not edit by hand.',
    '',
    '| id | file | category | title | author | licence proof | source page | upstream sha256 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const rows = entries
    .filter((e) => e['aliasOf'] === undefined)
    .map((e) => {
      const s = e['source'] as Record<string, string>;
      const cells = [e['id'], e['file'], e['category'], e['title'], e['author']].map(String);
      return `| ${[...cells, s['licenceProof'], s['pageUrl'], `\`${String(s['upstreamSha256'])}\``].join(' | ')} |`;
    });
  return `${[...head, ...rows].join('\n')}\n`;
}

function main(): void {
  const [upstream, bin = 'ffmpeg'] = process.argv.slice(2);
  if (upstream === undefined)
    throw new Error('usage: import-sfx <motion-graphics checkout> [ffmpeg]');
  for (const name of readdirSync(dir)) if (name.endsWith('.wav')) rmSync(join(dir, name));
  const entries = KIT.map((sound) => entryOf(bin, upstream, sound));
  const all = [...entries, ...aliasEntries(entries)];
  const processing = { sampleRate: SAMPLE_RATE, channels: 1, codec: 'pcm_s16le', peakDb: PEAK_DB };
  const index = { version: 1, processing, assets: all };
  writeFileSync(join(dir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  writeFileSync(join(dir, 'PROVENANCE.md'), provenance(all));
  process.stdout.write(
    `wrote ${String(entries.length)} sounds and ${String(all.length - entries.length)} aliases to ${dir}\n`,
  );
}

main();
