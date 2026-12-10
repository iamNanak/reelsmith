import { SCENE_THRESHOLD } from './shots.js';

/** Longest edge of the detect copy: decoding is the cost, a small copy makes scdet cheap. */
const DETECT_WIDTH = 320;

/**
 * One decode pass: scdet keeps only scene-change frames (sc_pass) and metadata prints their
 * `lavfi.scd.time` to stdout. scdet is LGPL ffmpeg; no extra build flags.
 */
export function sceneDetectArgs(input: string, threshold = SCENE_THRESHOLD): string[] {
  const filters = [
    `scale=w='min(${String(DETECT_WIDTH)},iw)':h=-2`,
    `scdet=threshold=${String(threshold)}:sc_pass=1`,
    'metadata=mode=print:file=-',
  ].join(',');
  return ['-nostdin', '-v', 'error', '-i', input, '-map', '0:v:0', '-an'].concat([
    '-vf',
    filters,
    '-f',
    'null',
    '-',
  ]);
}
