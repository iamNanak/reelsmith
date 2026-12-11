import type { TimeRange } from '@reelsmith/schema';
import { SCENE_THRESHOLD } from './shots.js';

/** Longest edge of the detect copy: decoding is the cost, a small copy makes scdet cheap. */
const DETECT_WIDTH = 320;

/**
 * One decode pass: scdet keeps only scene-change frames (sc_pass) and metadata prints their
 * `lavfi.scd.time` to stdout. scdet is LGPL ffmpeg; no extra build flags.
 */
export function sceneDetectArgs(
  input: string,
  options: { threshold?: number; range?: TimeRange } = {},
): string[] {
  const threshold = options.threshold ?? SCENE_THRESHOLD;
  const { range } = options;
  const seek =
    range === undefined
      ? []
      : ['-ss', secondsOf(range.startMs), '-t', secondsOf(range.endMs - range.startMs)];
  const filters = [
    `scale=w='min(${String(DETECT_WIDTH)},iw)':h=-2`,
    `scdet=threshold=${String(threshold)}:sc_pass=1`,
    'metadata=mode=print:file=-',
  ].join(',');
  return ['-nostdin', '-v', 'error', ...seek, '-i', input, '-map', '0:v:0', '-an'].concat([
    '-vf',
    filters,
    '-f',
    'null',
    '-',
  ]);
}

const secondsOf = (ms: number): string => (ms / 1000).toFixed(3);
