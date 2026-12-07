// Frame similarity: ffmpeg's ssim filter output, parsed and judged against thresholds.
import { err, ok, type Result } from '@reelsmith/schema';
import { round, verdict, type CheckResult } from './check-result.js';

export interface SsimFrame {
  /** 1-based frame number, as ffmpeg prints it. */
  readonly n: number;
  /** Combined Y/U/V score; 1 means identical. */
  readonly all: number;
}

export interface SsimThresholds {
  readonly frameMin: number;
  readonly meanMin: number;
}

/** Starting thresholds from the plan; tuned after spike D6. */
const SSIM_THRESHOLDS: SsimThresholds = { frameMin: 0.97, meanMin: 0.985 };

const STATS_LINE = /^n:(\d+)\s.*\bAll:([\d.]+)/;

/** Parses `ssim=stats_file=-` lines such as "n:1 Y:0.99 U:0.99 V:0.99 All:0.99 (20.1)". */
export function parseSsimStats(text: string): Result<SsimFrame[], string> {
  const frames = text.split(/\r?\n/).flatMap((line) => {
    const match = STATS_LINE.exec(line.trim());
    return match === null ? [] : [{ n: Number(match[1]), all: Number(match[2]) }];
  });
  return frames.length === 0
    ? err('no SSIM frame lines found in the ssim stats output')
    : ok(frames);
}

function worstOf(frames: readonly SsimFrame[]): SsimFrame | undefined {
  return frames.reduce<SsimFrame | undefined>(
    (worst, frame) => (worst === undefined || frame.all < worst.all ? frame : worst),
    undefined,
  );
}

export function checkSsim(
  frames: readonly SsimFrame[],
  thresholds: SsimThresholds = SSIM_THRESHOLDS,
): CheckResult {
  const worst = worstOf(frames);
  if (worst === undefined) {
    return verdict('ssim', { pass: false, detail: 'no frames were compared' });
  }
  const mean = frames.reduce((sum, frame) => sum + frame.all, 0) / frames.length;
  const metrics = {
    frames: frames.length,
    meanSsim: round(mean),
    minSsim: round(worst.all),
    worstFrame: worst.n,
  };
  const problems = [
    ...(worst.all < thresholds.frameMin
      ? [
          `frame ${String(worst.n)} scored ${String(round(worst.all))} (< ${String(thresholds.frameMin)})`,
        ]
      : []),
    ...(mean < thresholds.meanMin
      ? [`mean ${String(round(mean))} is below ${String(thresholds.meanMin)}`]
      : []),
  ];
  const detail = problems.length === 0 ? 'frames match the expected render' : problems.join('; ');
  return verdict('ssim', { pass: problems.length === 0, detail, metrics });
}

/** ffmpeg arguments that print one stats line per frame on stdout. */
export function ssimArgs(files: { actual: string; expected: string }): string[] {
  return [
    ...['-hide_banner', '-nostats', '-i', files.actual, '-i', files.expected],
    ...['-lavfi', '[0:v][1:v]ssim=stats_file=-', '-f', 'null', '-'],
  ];
}

/** SSIM pairs frames by position, so different counts make it meaningless: fail with both. */
export function checkFrameCounts(counts: {
  actual: number;
  expected: number;
}): CheckResult | undefined {
  if (counts.actual === counts.expected) return undefined;
  return verdict('ssim', {
    pass: false,
    detail: `the new reel has ${String(counts.actual)} frames, the expected reel has ${String(counts.expected)}`,
    metrics: { frames: counts.actual, expectedFrames: counts.expected },
  });
}

/** ffprobe arguments that print the number of video packets (one per frame). */
export function frameCountArgs(file: string): string[] {
  return [
    ...['-v', 'error', '-select_streams', 'v:0', '-count_packets'],
    ...['-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file],
  ];
}
