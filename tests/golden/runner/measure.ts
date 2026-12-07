// ffmpeg and ffprobe measurements of finished reels, through the no-shell runTool.
import { err, ok, type Result } from '@reelsmith/schema';
import { parseFramemd5, framemd5Args } from '../harness/checks/frame-hashes.js';
import {
  frameCountArgs,
  parseSsimStats,
  ssimArgs,
  type SsimFrame,
} from '../harness/checks/ssim.js';
import { runTool } from '../harness/run-tool.js';
import { bin } from '../../smoke/smoke-checks.js';

const LONG_MS = 15 * 60_000;

export async function frameCount(file: string): Promise<Result<number, string>> {
  const run = await runTool({
    bin: bin('ffprobe'),
    args: frameCountArgs(file),
    timeoutMs: LONG_MS,
  });
  if (!run.ok) return run;
  const count = Number(run.value.stdout.trim());
  return Number.isInteger(count) ? ok(count) : err(`ffprobe gave no frame count for ${file}`);
}

export async function ssimFrames(files: {
  actual: string;
  expected: string;
}): Promise<Result<SsimFrame[], string>> {
  const run = await runTool({ bin: bin('ffmpeg'), args: ssimArgs(files), timeoutMs: LONG_MS });
  return run.ok ? parseSsimStats(run.value.stdout) : run;
}

export async function frameHashes(file: string): Promise<Result<string[], string>> {
  const run = await runTool({ bin: bin('ffmpeg'), args: framemd5Args(file), timeoutMs: LONG_MS });
  return run.ok ? parseFramemd5(run.value.stdout) : run;
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(3);
}

/** One frame of `reel` at `atMs` as a JPEG. */
export async function grabStill(req: {
  reel: string;
  atMs: number;
  out: string;
}): Promise<Result<void, string>> {
  const args = ['-v', 'error', '-y', '-ss', seconds(req.atMs), '-i', req.reel];
  args.push('-frames:v', '1', '-q:v', '3', req.out);
  const run = await runTool({ bin: bin('ffmpeg'), args });
  return run.ok ? ok(undefined) : run;
}

/** Expected (left, before) and actual (right, after) side by side at `atMs`, half size. */
export async function compareStill(req: {
  actual: string;
  expected: string;
  atMs: number;
  out: string;
}): Promise<Result<void, string>> {
  const at = seconds(req.atMs);
  const args = ['-v', 'error', '-y', '-ss', at, '-i', req.expected, '-ss', at, '-i', req.actual];
  const filter = '[0:v]scale=-2:960[b];[1:v]scale=-2:960[a];[b][a]hstack=inputs=2';
  args.push('-filter_complex', filter, '-frames:v', '1', '-q:v', '3', req.out);
  const run = await runTool({ bin: bin('ffmpeg'), args });
  return run.ok ? ok(undefined) : run;
}
