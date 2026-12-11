// Several clips → one edit. The plan schema holds one source clip, so the clips are pre-joined
// into one intermediate file under `<home>/.studio/joins/` and analysed as one; a sidecar beside
// it records where each clip starts so the timeline can show the boundaries.
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { BridgeError } from '../work-files.js';
import {
  joinArgs,
  joinSegments,
  readProbe,
  type JoinSegment,
  type ProbedClip,
} from './join-graph.js';
import type { ProcessPort } from './process-run.js';
import type { StudioStore } from './studio-store.js';

export interface JoinDeps {
  readonly proc: ProcessPort;
  readonly store: StudioStore;
  readonly platform: NodeJS.Platform;
}

export interface JoinResult {
  readonly path: string;
  readonly segments: readonly JoinSegment[];
  readonly reused: boolean;
}

export const MAX_CLIPS = 12;

async function binary(deps: JoinDeps, name: string): Promise<string> {
  const found = await deps.proc.which(name);
  if (found === undefined)
    throw new BridgeError(424, `${name} is not on PATH; install FFmpeg first.`);
  return found;
}

async function probe(deps: JoinDeps, req: { ffprobe: string; path: string }): Promise<ProbedClip> {
  const args = ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', req.path];
  const out = await deps.proc.run(req.ffprobe, args);
  const clip = out.code === 0 ? readProbe(req.path, out.stdout) : undefined;
  if (clip === undefined)
    throw new BridgeError(422, `${basename(req.path)} is not a video FFmpeg can read.`);
  return clip;
}

/** Same clips, same order, same files → the same join, reused. */
async function joinKey(paths: readonly string[]): Promise<string> {
  const hash = createHash('sha256');
  for (const path of paths) {
    const info = await stat(path).catch(() => undefined);
    if (info?.isFile() !== true) throw new BridgeError(404, `No clip at ${path}`);
    hash.update(`${path}|${String(info.size)}|${String(info.mtimeMs)}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}

export function sidecarName(joinedPath: string): string {
  return `joins/${basename(joinedPath).replace(/\.mp4$/, '')}.json`;
}

export async function joinClips(deps: JoinDeps, paths: readonly string[]): Promise<JoinResult> {
  if (paths.length < 2 || paths.length > MAX_CLIPS) {
    throw new BridgeError(
      400,
      `Join 2 to ${String(MAX_CLIPS)} clips, not ${String(paths.length)}.`,
    );
  }
  const output = await deps.store.path(`joins/join-${await joinKey(paths)}.mp4`);
  const saved = (await deps.store.read(sidecarName(output))) as
    { segments?: JoinSegment[] } | undefined;
  if (saved?.segments !== undefined)
    return { path: output, segments: saved.segments, reused: true };
  const [ffmpeg, ffprobe] = [await binary(deps, 'ffmpeg'), await binary(deps, 'ffprobe')];
  const clips: ProbedClip[] = [];
  for (const path of paths) clips.push(await probe(deps, { ffprobe, path }));
  const result = await deps.proc.run(ffmpeg, joinArgs({ clips, output, platform: deps.platform }));
  if (result.code !== 0) {
    throw new BridgeError(
      500,
      `FFmpeg could not join the clips: ${result.stderr.trim().split('\n').slice(-3).join(' ')}`,
    );
  }
  const segments = joinSegments(clips);
  await deps.store.write(sidecarName(output), { version: 1, output, segments });
  return { path: output, segments, reused: false };
}
