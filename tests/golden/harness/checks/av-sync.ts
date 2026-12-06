// A/V sync on the synthetic flash+beep clip: when does each white flash show, and each beep sound?
import { verdict, round, type CheckResult } from './check-result.js';

/**
 * Pulls one value per frame (or audio window) for `key` out of ffmpeg `metadata=print` /
 * `ametadata=print` output, e.g. "lavfi.signalstats.YAVG=235.0". "-inf" becomes -Infinity.
 */
export function parseMetadataSeries(text: string, key: string): number[] {
  const prefix = `${key}=`;
  return text.split(/\r?\n/).flatMap((line) => {
    const at = line.indexOf(prefix);
    if (at === -1) return [];
    const raw = line.slice(at + prefix.length).trim();
    const value = raw === '-inf' ? -Infinity : Number(raw);
    return Number.isNaN(value) ? [] : [value];
  });
}

/** Times (ms) where a series first rises to or above the threshold. */
function onsets(values: readonly number[], threshold: number, stepMs: number): number[] {
  return values.flatMap((value, i) => {
    const before = values[i - 1];
    const rising = value >= threshold && (before === undefined || before < threshold);
    return rising ? [round(i * stepMs, 1)] : [];
  });
}

/** Frames whose average luma (0–255) jumps to 128 or more: the flash frames. */
export function detectFlashOnsets(luma: readonly number[], fps: number, threshold = 128): number[] {
  return onsets(luma, threshold, 1000 / fps);
}

/** Audio windows whose RMS level (dBFS) rises to -30 or more: the beeps. */
export function detectBeepOnsets(
  rmsDb: readonly number[],
  windowMs: number,
  thresholdDb = -30,
): number[] {
  return onsets(rmsDb, thresholdDb, windowMs);
}

export interface AvSyncInput {
  readonly flashesMs: readonly number[];
  readonly beepsMs: readonly number[];
  readonly fps: number;
}

function nearest(target: number, candidates: readonly number[]): number | undefined {
  return candidates.reduce<number | undefined>(
    (best, value) =>
      best === undefined || Math.abs(value - target) < Math.abs(best - target) ? value : best,
    undefined,
  );
}

/** Each flash is paired with the nearest beep; every |beep - flash| must be within one frame. */
export function checkAvSync({ flashesMs, beepsMs, fps }: AvSyncInput): CheckResult {
  const frameMs = 1000 / fps;
  if (flashesMs.length === 0 || flashesMs.length !== beepsMs.length) {
    const detail = `found ${String(flashesMs.length)} flashes and ${String(beepsMs.length)} beeps; expected the same non-zero count`;
    return verdict('av-sync', { pass: false, detail });
  }
  const offsets = flashesMs.map((flash) => (nearest(flash, beepsMs) ?? Infinity) - flash);
  const worst = offsets.reduce(
    (max, offset) => (Math.abs(offset) > Math.abs(max) ? offset : max),
    0,
  );
  const pass = Math.abs(worst) <= frameMs;
  const direction = worst > 0 ? 'late' : 'early';
  const detail = pass
    ? `audio within one frame of video at all ${String(offsets.length)} markers`
    : `audio is ${String(round(Math.abs(worst), 1))} ms ${direction} (limit ${String(round(frameMs, 1))} ms)`;
  return verdict('av-sync', {
    pass,
    detail,
    metrics: { markers: offsets.length, worstOffsetMs: round(worst, 1) },
  });
}

/** ffmpeg arguments that print each frame's average luma on stdout. */
export function lumaArgs(file: string): string[] {
  return [
    ...['-hide_banner', '-nostats', '-i', file, '-map', '0:v:0'],
    ...['-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'],
  ];
}

/** ffmpeg arguments that print the RMS level of each `windowMs` audio window on stdout (48 kHz). */
export function rmsArgs(file: string, windowMs = 10): string[] {
  const samples = String((48_000 * windowMs) / 1000);
  const filter = `aresample=48000,asetnsamples=n=${samples}:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-`;
  return [
    '-hide_banner',
    '-nostats',
    '-i',
    file,
    '-map',
    '0:a:0',
    '-af',
    filter,
    '-f',
    'null',
    '-',
  ];
}
