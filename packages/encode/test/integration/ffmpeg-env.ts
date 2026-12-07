import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import { checkToolchain } from '../../src/application/check-toolchain.js';
import type { ToolDeps } from '../../src/application/run-tool.js';
import type { OutputEncoders } from '../../src/domain/encoder-args.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import { hostOs, type HostOs } from '../../src/domain/toolchain.js';

/** Shared setup for encode's integration tests (they need a real ffmpeg). */

// platform's findBinary: PATH (`;` and `.exe` on Windows), then the Homebrew folders.
const ffmpegPath = await findBinary('ffmpeg');
const ffprobePath = await findBinary('ffprobe');

export const ffmpegPresent = ffmpegPath !== undefined && ffprobePath !== undefined;

/** The OS of this machine: it decides which encoders encode may use. */
export const os: HostOs = hostOs(process.platform);

export function toolDeps(): ToolDeps & { readonly os: HostOs } {
  if (ffmpegPath === undefined || ffprobePath === undefined) throw new Error('ffmpeg missing');
  return { runner: createNodeProcessRunner(), ffmpegPath, ffprobePath, os };
}

/**
 * This machine's encoders, chosen by the real checkToolchain (VideoToolbox on macOS, Media
 * Foundation or OpenH264 on Windows, OpenH264 on Linux). The toolchain test fails loudly if
 * the check fails; the fallback only keeps the other suites importable.
 */
export const encoders: OutputEncoders = await (async () => {
  const fallback: OutputEncoders = { video: 'h264_videotoolbox', audio: 'aac_at' };
  if (!ffmpegPresent) return fallback;
  const toolchain = await checkToolchain(toolDeps());
  if (!toolchain.ok) return fallback;
  return { video: toolchain.value.videoEncoder, audio: toolchain.value.audioEncoder };
})();

export async function makeTempDir(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-encode-'));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** Runs ffmpeg synchronously to make a fixture; throws on failure (a test bug). */
export function ffmpegSync(args: readonly string[]): string {
  if (ffmpegPath === undefined) throw new Error('ffmpeg missing');
  return execFileSync(ffmpegPath, ['-hide_banner', '-nostdin', '-y', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Runs ffmpeg synchronously and returns its raw stdout (e.g. decoded pixels). */
export function ffmpegBytes(args: readonly string[]): Uint8Array {
  if (ffmpegPath === undefined) throw new Error('ffmpeg missing');
  const out = execFileSync(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  });
  return new Uint8Array(out);
}

/** Runs ffmpeg and returns stderr, where analysis filters (ebur128) print results. */
export function ffmpegStderr(args: readonly string[]): string {
  if (ffmpegPath === undefined) throw new Error('ffmpeg missing');
  const result = spawnSync(ffmpegPath, ['-hide_banner', '-nostdin', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.slice(-2000)}`);
  return result.stderr;
}

/** ffprobe JSON for a file, for assertions. */
export function ffprobeJson(path: string, extra: readonly string[] = []): unknown {
  if (ffprobePath === undefined) throw new Error('ffprobe missing');
  const out = execFileSync(
    ffprobePath,
    ['-v', 'error', '-show_format', '-show_streams', ...extra, '-of', 'json', '-i', path],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(out) as unknown;
}

/** A lavfi source description, escaped by the same FilterGraphBuilder the encoder uses. */
export function lavfi(name: string, args: Readonly<Record<string, string | number>>): string {
  return new FilterGraphBuilder().chain({ filters: [filter(name, args)] }).build();
}

export interface Ebur128Summary {
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
}

/** Reads the Summary block of `ebur128=peak=true` (ffmpeg's independent EBU R128 meter). */
function parseEbur128(stderr: string): Ebur128Summary {
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  const integrated = /I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1];
  const peak = /Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1];
  if (integrated === undefined || peak === undefined) throw new Error('no ebur128 summary');
  const value = (text: string): number => (text === '-inf' ? -Infinity : Number(text));
  return { integratedLufs: value(integrated), truePeakDbtp: value(peak) };
}

/** Integrated loudness and true peak of a file's first audio stream (optionally filtered first). */
export function measureEbur128(path: string, preFilter = 'anull'): Ebur128Summary {
  const stderr = ffmpegStderr([
    ...['-nostats', '-i', path, '-map', '0:a:0'],
    ...['-af', `${preFilter},ebur128=peak=true`, '-f', 'null', '-'],
  ]);
  return parseEbur128(stderr);
}
