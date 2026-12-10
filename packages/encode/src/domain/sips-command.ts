import type { Orientation } from './exif-orientation.js';

/** Arguments for macOS `sips` to turn an image (HEIC) into a PNG. Paths stay whole arguments. */
export function sipsArgs(input: string, output: string): string[] {
  return ['-s', 'format', 'png', input, '--out', output];
}

/** The quarter turns and flips, in order, that show a stored picture upright (EXIF rules). */
const UPRIGHT_STEPS: Readonly<Record<Orientation, readonly (readonly string[])[]>> = {
  1: [],
  2: [['-f', 'horizontal']],
  3: [['-r', '180']],
  4: [['-f', 'vertical']],
  5: [
    ['-r', '90'],
    ['-f', 'horizontal'],
  ],
  6: [['-r', '90']],
  7: [
    ['-r', '90'],
    ['-f', 'vertical'],
  ],
  8: [['-r', '270']],
};

/**
 * `sips` runs that turn a converted picture upright in place, one step per run (so the order
 * is ours, not sips's). sips keeps the HEIC's orientation as PNG metadata, which the decoder
 * ignores, so without this a turned phone photo would draw sideways. The tag stays in the file;
 * the pixels are upright.
 */
export function sipsUprightArgs(orientation: Orientation, path: string): string[][] {
  return UPRIGHT_STEPS[orientation].map((step) => [...step, path, '--out', path]);
}
