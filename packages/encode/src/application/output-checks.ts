import {
  engineError,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import type { OutputEncoders } from '../domain/encoder-args.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { frameToMs } from '../domain/rational.js';
import { verifyOutput, type VerifiedOutput } from '../domain/verify-output.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { FaceTrackReader } from '../ports/face-track-reader.port.js';
import type { OutputFs } from '../ports/output-fs.port.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import type { ToolDeps } from './run-tool.js';
import type { SourceMemo } from './source-memo.js';

export interface ProgressInfo {
  readonly stage: string;
  readonly percent: number;
  readonly note?: string;
}
export type ProgressFn = (p: ProgressInfo) => void;

/** Everything the encoding use cases need. */
export interface ReelDeps extends ToolDeps {
  readonly probe: SourceProbe;
  readonly fs: OutputFs;
  /** Owned LUTs and sound effects, looked up by id. */
  readonly assets: AssetLibrary;
  /** Reads face-track.json for auto-reframe; absent → never reframe (centre crop). */
  readonly faceTracks?: FaceTrackReader;
  /** Per-clip probe, auto colour and first-frame offset, kept across renders and drafts. */
  readonly memo?: SourceMemo;
}

/** The use cases that write an MP4 also need the machine's encoders (from checkToolchain). */
export interface EncoderDeps extends ReelDeps {
  readonly encoders: OutputEncoders;
}

/** Peak video + audio bitrate in bytes per second, and the free-space safety factor. */
const PEAK_BYTES_PER_SECOND = (14_000_000 + 192_000) / 8;
const SPACE_FACTOR = 2;

/** The folder of an absolute path, with `/` or (Windows) `\` separators. */
export function parentDir(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (at <= 0) return path.startsWith('\\') ? '\\' : '/';
  const dir = path.slice(0, at);
  return /^[A-Za-z]:$/.test(dir) ? `${dir}\\` : dir;
}

/** Refuses to start when the output folder has less than 2× the reel's worst-case size. */
export async function checkSpace(
  fs: OutputFs,
  out: { readonly outPath: string; readonly frameRate: FrameRate },
  plan: FrameSpanPlan,
): Promise<EngineError | undefined> {
  const seconds = frameToMs(plan.frameCount, out.frameRate) / 1000;
  const needed = Math.ceil(seconds * PEAK_BYTES_PER_SECOND * SPACE_FACTOR);
  const free = await fs.freeBytes(parentDir(out.outPath));
  if (free >= needed) return undefined;
  const mb = (bytes: number): string => `${String(Math.ceil(bytes / 1e6))} MB`;
  return engineError(
    'DISK_FULL',
    `Not enough free disk space: need about ${mb(needed)}, have ${mb(free)}.`,
    'Free some disk space and render again.',
  );
}

/** Probes the freshly written `.part` file and checks it with verifyOutput. */
export interface PartFile {
  readonly path: string;
  readonly frameCount: number;
  readonly frameRate: FrameRate;
  readonly size: CanvasSize;
}

export async function verifyPart(
  deps: ReelDeps,
  part: PartFile,
  signal?: AbortSignal,
): Promise<Result<VerifiedOutput, EngineError>> {
  const facts = await deps.probe.probe(part.path, signal);
  if (!facts.ok) return facts;
  const { frameRate, frameCount, size } = part;
  return verifyOutput(facts.value, { frameRate, frameCount, size });
}

export const nothingKept = (): EngineError =>
  engineError('NOTHING_KEPT', 'The cuts remove the whole clip.', 'Keep at least part of it.');
