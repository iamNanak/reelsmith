import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { parseSceneChanges, sceneDetectArgs } from '@reelsmith/analyze';
import type { ProcessRunner } from '@reelsmith/platform';
import { err, ok, type Result } from '@reelsmith/schema';
import type { ShotCrop } from '../../domain/footage-frame.js';
import {
  mineShots,
  sampleOf,
  type FrameSample,
  type MinedFile,
} from '../../domain/footage-shots.js';

export interface FootageTools {
  readonly runner: ProcessRunner;
  readonly ffmpeg: string;
  readonly ffprobe: string;
}

export interface ScannedFile extends MinedFile {
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  /** Per shot, the JPEG of its middle (same order as `shots`), or '' when it failed. */
  readonly thumbnails: readonly string[];
}

const QUIET = ['-nostdin', '-hide_banner', '-v', 'error'];
const SAMPLE = { width: 96, height: 54 };
const THUMB_WIDTH = 320;
/** Footage over ten minutes is sampled once a second instead of four times. */
const LONG_MS = 600_000;

const seconds = (ms: number): string => (ms / 1000).toFixed(3);

interface Probed {
  readonly durationMs: number;
  /** Size as shown: a phone clip turned by 90° swaps width and height. */
  readonly width: number;
  readonly height: number;
}

interface ProbeJson {
  format?: { duration?: string };
  streams?: { width?: number; height?: number; side_data_list?: { rotation?: number }[] }[];
}

type ProbeStream = NonNullable<ProbeJson['streams']>[number];

/** A phone clip stored sideways with a 90° rotation tag shows tall. */
function shownSize(stream: ProbeStream): { width: number; height: number } {
  const rotation = stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  const width = stream.width ?? 0;
  const height = stream.height ?? 0;
  return Math.abs(rotation) % 180 === 90 ? { width: height, height: width } : { width, height };
}

function parsed(text: string): ProbeJson | undefined {
  try {
    return JSON.parse(text) as ProbeJson;
  } catch {
    return undefined;
  }
}

/** Length and shown size from ffprobe's JSON, or undefined when it cannot read them. */
export function parseProbe(text: string): Probed | undefined {
  const json = parsed(text) ?? {};
  const seconds = Number.parseFloat(json.format?.duration ?? '');
  const size = shownSize(json.streams?.[0] ?? {});
  const known = Number.isFinite(seconds) && seconds > 0 && size.width > 0 && size.height > 0;
  return known ? { durationMs: Math.round(seconds * 1000), ...size } : undefined;
}

async function probeOf(tools: FootageTools, path: string): Promise<Probed | undefined> {
  const show = ['-show_entries', 'format=duration:stream=width,height:stream_side_data=rotation'];
  const args = ['-v', 'error', '-select_streams', 'v:0', ...show, '-of', 'json', path];
  const run = await tools.runner.run({ file: tools.ffprobe, args });
  return run.ok ? parseProbe(new TextDecoder().decode(run.value.stdout)) : undefined;
}

async function cutsOf(tools: FootageTools, path: string): Promise<number[] | undefined> {
  const run = await tools.runner.run({ file: tools.ffmpeg, args: sceneDetectArgs(path) });
  return run.ok ? parseSceneChanges(new TextDecoder().decode(run.value.stdout)) : undefined;
}

/** Tiny grey frames, a few a second, read once for brightness, motion and text. */
async function samplesOf(
  tools: FootageTools,
  at: { path: string; durationMs: number },
): Promise<FrameSample[] | undefined> {
  const fps = at.durationMs > LONG_MS ? 1 : 4;
  const vf = `fps=${String(fps)},scale=${String(SAMPLE.width)}:${String(SAMPLE.height)},format=gray`;
  const args = [...QUIET, '-i', at.path, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', vf];
  const run = await tools.runner.run({
    file: tools.ffmpeg,
    args: [...args, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
  });
  if (!run.ok) return undefined;
  const size = SAMPLE.width * SAMPLE.height;
  const bytes = run.value.stdout;
  const samples: FrameSample[] = [];
  let previous: Uint8Array | undefined;
  for (let k = 0; (k + 1) * size <= bytes.length; k += 1) {
    const frame = bytes.subarray(k * size, (k + 1) * size);
    samples.push(sampleOf(frame, { atMs: Math.round((k * 1000) / fps), previous, size: SAMPLE }));
    previous = frame;
  }
  return samples;
}

async function thumbnail(
  tools: FootageTools,
  at: { path: string; atMs: number; out: string; crop: ShotCrop },
): Promise<string> {
  const temp = `${at.out}.part.jpg`;
  const args = [...QUIET, '-ss', seconds(at.atMs), '-i', at.path, '-frames:v', '1'];
  const kept = (1 - at.crop.top - at.crop.bottom).toFixed(3);
  // The thumbnail shows only the band a visual will show.
  const crop = `crop=iw:ih*${kept}:0:ih*${at.crop.top.toFixed(3)}`;
  const vf = `${crop},scale=${String(THUMB_WIDTH)}:-2`;
  const run = await tools.runner.run({
    file: tools.ffmpeg,
    args: [...args, '-vf', vf, '-q:v', '5', '-y', temp],
  });
  if (!run.ok) return '';
  await rename(temp, at.out);
  return at.out;
}

/** One video → its usable shots with a thumbnail each, written under `dir`. */
export async function scanFootage(
  tools: FootageTools,
  at: { path: string; dir: string },
): Promise<Result<ScannedFile, string>> {
  const probed = await probeOf(tools, at.path);
  if (probed === undefined) return err('ffprobe could not read its length and size');
  const { durationMs } = probed;
  const cuts = await cutsOf(tools, at.path);
  const samples = await samplesOf(tools, { path: at.path, durationMs });
  if (cuts === undefined || samples === undefined) return err('ffmpeg could not read its frames');
  const mined = mineShots({ cutsMs: cuts, durationMs, samples });
  await mkdir(at.dir, { recursive: true });
  const thumbnails: string[] = [];
  for (const shot of mined.shots) {
    const atMs = Math.round((shot.startMs + shot.endMs) / 2);
    const out = join(at.dir, `shot-${String(shot.startMs)}.jpg`);
    thumbnails.push(await thumbnail(tools, { path: at.path, atMs, out, crop: shot.crop }));
  }
  return ok({ ...mined, ...probed, thumbnails });
}
