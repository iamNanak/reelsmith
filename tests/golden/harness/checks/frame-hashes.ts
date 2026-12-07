// Determinism: two renders of one plan must decode to the same video frames. The MP4 bytes are
// not compared, because the container (creation time, encoder tags) can differ between runs.
import { err, ok, type Result } from '@reelsmith/schema';
import { verdict, type CheckResult } from './check-result.js';

const FRAME_LINE = /^\d+,.*,\s*([a-f0-9]{32})$/;

/** Parses `ffmpeg -f framemd5` output: one md5 per decoded frame. */
export function parseFramemd5(text: string): Result<string[], string> {
  const hashes = text.split(/\r?\n/).flatMap((line) => {
    const match = FRAME_LINE.exec(line.trim());
    return match?.[1] === undefined ? [] : [match[1]];
  });
  return hashes.length === 0 ? err('no frame lines in the framemd5 output') : ok(hashes);
}

export function checkDeterminism(first: readonly string[], second: readonly string[]): CheckResult {
  if (first.length !== second.length) {
    const detail = `the two renders have ${String(first.length)} and ${String(second.length)} frames`;
    return verdict('determinism', { pass: false, detail });
  }
  const differing = first.filter((hash, i) => hash !== second[i]).length;
  const firstDiff = first.findIndex((hash, i) => hash !== second[i]);
  const detail =
    differing === 0
      ? `two renders decode to the same ${String(first.length)} frames`
      : `${String(differing)} of ${String(first.length)} frames differ between two renders; first at frame ${String(firstDiff)}`;
  return verdict('determinism', {
    pass: differing === 0,
    detail,
    metrics: { frames: first.length, differing },
  });
}

/** ffmpeg arguments that print an md5 per decoded frame of the first video stream. */
export function framemd5Args(file: string): string[] {
  return [...['-v', 'error', '-i', file, '-map', '0:v:0'], ...['-f', 'framemd5', '-']];
}
