import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import type { ProbeFacts } from '../domain/probe-facts.js';
import {
  MIN_SHARE_KBPS,
  retryKbps,
  SHARE_LIMIT_BYTES,
  shareCopyArgs,
  shareVideoKbps,
} from '../domain/share-copy.js';
import { progressPercent } from '../domain/source-reel-command.js';
import { framesInFile } from '../domain/source-warnings.js';
import { verifyOutput } from '../domain/verify-output.js';
import type { EncoderDeps, PartFile, ProgressFn } from './output-checks.js';
import { runTool } from './run-tool.js';

export interface ShareCopyRequest {
  /** The finished, verified reel. */
  readonly reelPath: string;
  /** Where the copy goes; `.part` is written first and renamed once it passes its checks. */
  readonly sharePath: string;
  readonly signal?: AbortSignal;
  readonly onProgress?: ProgressFn;
}

export type ShareWarningCode = 'SHARE_COPY_TOO_LONG' | 'SHARE_COPY_TOO_BIG' | 'SHARE_COPY_FAILED';

export interface ShareWarning {
  readonly code: ShareWarningCode;
  readonly message: string;
  readonly hint: string;
}

/** What happened: the reel is small enough, a copy was made, or (with a reason) none was. */
export type ShareCopyResult =
  | { readonly kind: 'not-needed'; readonly sizeBytes: number }
  | {
      readonly kind: 'made';
      readonly path: string;
      readonly sizeBytes: number;
      readonly videoKbps: number;
    }
  | { readonly kind: 'skipped'; readonly warning: ShareWarning };

const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

function skipped(code: ShareWarningCode, message: string, hint: string): ShareCopyResult {
  return { kind: 'skipped', warning: { code, message, hint } };
}

function failed(reason: string): ShareCopyResult {
  return skipped(
    'SHARE_COPY_FAILED',
    `No share copy was made: ${reason}`,
    'The reel itself is fine; render again to retry the copy.',
  );
}

/** The reel's frame grid, frame count and picture size, which the copy must keep. */
function reelPart(facts: ProbeFacts, partPath: string): PartFile | undefined {
  const { video } = facts;
  const rate: FrameRate | undefined = video?.avgFrameRate ?? video?.rFrameRate;
  if (video === undefined || rate === undefined || rate.num <= 0) return undefined;
  const frameCount = framesInFile(
    { durationMs: video.durationMs ?? facts.durationMs, ...withFrames(video.frameCount) },
    rate,
  );
  const size = { width: video.displayWidth, height: video.displayHeight };
  return { path: partPath, frameCount, frameRate: rate, size };
}

function withFrames(frameCount: number | undefined): { frameCount?: number } {
  return frameCount === undefined ? {} : { frameCount };
}

/** One encode of the copy at `kbps`: ffmpeg, then one probe for the reel checks and the size. */
async function attempt(
  deps: EncoderDeps,
  req: ShareCopyRequest,
  run: { part: PartFile; kbps: number },
): Promise<Result<number, EngineError>> {
  const { part, kbps } = run;
  const args = shareCopyArgs({
    inPath: req.reelPath,
    partPath: part.path,
    encoders: deps.encoders,
    rate: part.frameRate,
    videoKbps: kbps,
  });
  const onStderrLine = (line: string): void => {
    const percent = progressPercent(line, part.frameCount);
    if (percent !== undefined) req.onProgress?.({ stage: 'share', percent });
  };
  const options = { onStderrLine, ...(req.signal === undefined ? {} : { signal: req.signal }) };
  const encoded = await runTool(deps, { tool: 'ffmpeg', args, options });
  if (!encoded.ok) return encoded;
  const facts = await deps.probe.probe(part.path, req.signal);
  if (!facts.ok) return facts;
  const { frameRate, frameCount, size: canvas } = part;
  const verified = verifyOutput(facts.value, { frameRate, frameCount, size: canvas });
  if (!verified.ok) return verified;
  const size = facts.value.sizeBytes;
  return size === undefined ? err(engineError('INPUT_CORRUPT', 'no size')) : ok(size);
}

/** Encodes, and once more lower if the encoder overshot; the part is renamed or removed. */
async function encodeCopy(
  deps: EncoderDeps,
  req: ShareCopyRequest,
  run: { part: PartFile; kbps: number },
): Promise<Result<ShareCopyResult, EngineError>> {
  let kbps = run.kbps;
  for (let tries = 1; tries <= 2; tries++) {
    const size = await attempt(deps, req, { part: run.part, kbps });
    if (!size.ok) {
      await deps.fs.remove(run.part.path);
      if (size.error.code === 'ABORTED' || req.signal?.aborted === true) return size;
      return ok(failed(size.error.message));
    }
    if (size.value <= SHARE_LIMIT_BYTES) {
      await deps.fs.rename(run.part.path, req.sharePath);
      req.onProgress?.({ stage: 'share', percent: 100 });
      return ok({ kind: 'made', path: req.sharePath, sizeBytes: size.value, videoKbps: kbps });
    }
    if (tries === 2) break;
    kbps = retryKbps(kbps, size.value);
  }
  await deps.fs.remove(run.part.path);
  return ok(tooBig());
}

function tooBig(): ShareCopyResult {
  return skipped(
    'SHARE_COPY_TOO_BIG',
    `The encoder could not fit a share copy under ${mb(SHARE_LIMIT_BYTES)}.`,
    'Share the reel itself, or cut it shorter.',
  );
}

function tooLong(durationMs: number): ShareCopyResult {
  const minutes = (durationMs / 60_000).toFixed(1);
  return skipped(
    'SHARE_COPY_TOO_LONG',
    `At ${minutes} minutes the reel cannot fit under ${mb(SHARE_LIMIT_BYTES)} and still look good.`,
    'Share the reel itself, or cut it under about 7 minutes.',
  );
}

/**
 * A copy of a finished reel that fits under 28 MB (chat apps and mail), made only when the reel
 * is bigger. The video is re-encoded at the bitrate that fits; the audio is copied as mixed.
 * Every problem comes back as a warning: the reel itself is never at risk. Only a cancel is an
 * error (ABORTED).
 */
export async function makeShareCopy(
  deps: EncoderDeps,
  req: ShareCopyRequest,
): Promise<Result<ShareCopyResult, EngineError>> {
  const facts = await deps.probe.probe(req.reelPath, req.signal);
  if (!facts.ok) {
    return facts.error.code === 'ABORTED' ? facts : ok(failed(facts.error.message));
  }
  const { sizeBytes, durationMs } = facts.value;
  if (sizeBytes === undefined) return ok(failed('the reel size could not be read.'));
  if (sizeBytes <= SHARE_LIMIT_BYTES) return ok({ kind: 'not-needed', sizeBytes });
  const part = reelPart(facts.value, `${req.sharePath}.part`);
  if (part === undefined) return ok(failed('the reel has no readable video stream.'));
  const kbps = shareVideoKbps(durationMs);
  if (kbps < MIN_SHARE_KBPS) return ok(tooLong(durationMs));
  return encodeCopy(deps, req, { part, kbps });
}
