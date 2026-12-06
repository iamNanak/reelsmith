// Loudness: ffmpeg `ebur128=peak=true` summary vs the social-video target.
import { err, ok, type Result } from '@reelsmith/schema';
import { skipped, verdict, type CheckResult } from './check-result.js';

export interface LoudnessSummary {
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
}

const LOUDNESS_TARGET = { lufs: -14, toleranceLu: 1, maxTruePeakDbtp: -1 } as const;

function readLevel(text: string, pattern: RegExp): number | undefined {
  const match = pattern.exec(text);
  if (match?.[1] === undefined) return undefined;
  return match[1] === '-inf' ? -Infinity : Number(match[1]);
}

/** Reads "I: -14.2 LUFS" and "Peak: -1.3 dBFS" from the Summary block ffmpeg prints on stderr. */
export function parseEbur128Summary(stderr: string): Result<LoudnessSummary, string> {
  const start = stderr.lastIndexOf('Summary:');
  if (start === -1) return err('no ebur128 Summary block in the ffmpeg output');
  const summary = stderr.slice(start);
  const integratedLufs = readLevel(summary, /\bI:\s+(-inf|-?[\d.]+)\s+LUFS/);
  const truePeakDbtp = readLevel(summary, /\bPeak:\s+(-inf|-?[\d.]+)\s+dBFS/);
  if (integratedLufs === undefined || truePeakDbtp === undefined) {
    return err(
      'ebur128 Summary is missing the integrated loudness or the true peak (use peak=true)',
    );
  }
  return ok({ integratedLufs, truePeakDbtp });
}

/** Pass `undefined` for a render without audio: the check is skipped. */
export function checkLoudness(summary: LoudnessSummary | undefined): CheckResult {
  if (summary === undefined) return skipped('loudness', 'the render has no audio');
  const { lufs, toleranceLu, maxTruePeakDbtp } = LOUDNESS_TARGET;
  const { integratedLufs, truePeakDbtp } = summary;
  const problems = [
    ...(Math.abs(integratedLufs - lufs) > toleranceLu
      ? [
          `integrated ${String(integratedLufs)} LUFS is outside ${String(lufs)} ±${String(toleranceLu)}`,
        ]
      : []),
    ...(truePeakDbtp > maxTruePeakDbtp
      ? [`true peak ${String(truePeakDbtp)} dBTP is above ${String(maxTruePeakDbtp)}`]
      : []),
  ];
  const detail =
    problems.length === 0
      ? `${String(integratedLufs)} LUFS, peak ${String(truePeakDbtp)} dBTP`
      : problems.join('; ');
  return verdict('loudness', {
    pass: problems.length === 0,
    detail,
    metrics: { integratedLufs, truePeakDbtp },
  });
}

/** ffmpeg arguments that measure the file's audio; the summary is printed on stderr. */
export function ebur128Args(file: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-i',
    file,
    '-map',
    '0:a:0',
    '-af',
    'ebur128=peak=true',
    '-f',
    'null',
    '-',
  ];
}
