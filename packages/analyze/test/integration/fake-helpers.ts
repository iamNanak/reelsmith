// Stand-ins for reelsmith-vision, one per exit code of its contract (native/vision/README.md),
// and a tiny synthetic clip maker. Used with real ffmpeg on either side of the helper.
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Reads BGRA frames, writes one gray byte (the green channel) per pixel. Exits 0. */
const PASSING_HELPER = `#!/usr/bin/env node
const size = process.argv[process.argv.indexOf('--in-size') + 1].split('x').map(Number);
const frameBytes = size[0] * size[1] * 4;
let pending = Buffer.alloc(0);
let frames = 0;
process.stderr.write(JSON.stringify({ event: 'start' }) + '\\n');
process.stdin.on('data', (chunk) => {
  pending = Buffer.concat([pending, chunk]);
  while (pending.length >= frameBytes) {
    const frame = pending.subarray(0, frameBytes);
    const out = Buffer.alloc(frameBytes / 4);
    for (let i = 0; i < out.length; i += 1) out[i] = frame[i * 4 + 1];
    process.stdout.write(out);
    pending = pending.subarray(frameBytes);
    frames += 1;
  }
});
process.stdin.on('end', () => {
  process.stderr.write(JSON.stringify({ event: 'progress', done: true, frames }) + '\\n');
});
`;

/** A helper that holds still until it is killed, so a test can abort mid-mask. */
const SLOW_HELPER = `#!/bin/sh
echo '{"event":"start"}' >&2
exec sleep 60
`;

function failingHelper(exitCode: number, code: string): string {
  const line = JSON.stringify({ event: 'error', code, message: `fake ${code}` });
  return `#!/bin/sh\necho '${line}' >&2\nexit ${String(exitCode)}\n`;
}

const FAKE_HELPERS = {
  ok: PASSING_HELPER,
  io: failingHelper(1, 'IO_ERROR'),
  oldMacos: failingHelper(3, 'UNSUPPORTED_OS'),
  truncated: failingHelper(4, 'TRUNCATED_FRAME'),
  vision: failingHelper(5, 'VISION_FAILED'),
  exit137: '#!/bin/sh\nexit 137\n',
  killed: '#!/bin/sh\nkill -9 $$\n',
  slow: SLOW_HELPER,
} as const;

export type FakeHelper = keyof typeof FAKE_HELPERS;

/** Writes the named fake helper into `dir` as an executable and returns its path. */
export function writeFakeHelper(dir: string, name: FakeHelper): string {
  const path = join(dir, `fake-vision-${name}`);
  writeFileSync(path, FAKE_HELPERS[name]);
  chmodSync(path, 0o755);
  return path;
}

export interface SyntheticClip {
  readonly ffmpeg: string;
  readonly path: string;
  readonly seconds: number;
  readonly size: string;
  /** Counter-clockwise display rotation stored in the container (ffmpeg -display_rotation). */
  readonly rotation?: number;
  readonly withAudio?: boolean;
  /** Audio length when it differs from the video (audio running past the last frame). */
  readonly audioSeconds?: number;
  readonly videoless?: boolean;
}

/** A small test-pattern clip at 30 fps, written with ffmpeg. */
export function makeClip(clip: SyntheticClip): string {
  const time = String(clip.seconds);
  const inputs = clip.videoless
    ? []
    : ['-f', 'lavfi', '-i', `testsrc2=size=${clip.size}:rate=30:duration=${time}`];
  const audio =
    clip.withAudio === true || clip.videoless === true
      ? [
          '-f',
          'lavfi',
          '-i',
          `sine=frequency=440:duration=${String(clip.audioSeconds ?? clip.seconds)}`,
        ]
      : [];
  const raw = clip.rotation === undefined ? clip.path : `${clip.path}.raw.mp4`;
  run(clip.ffmpeg, ['-v', 'error', '-y', ...inputs, ...audio, '-pix_fmt', 'yuv420p', raw]);
  if (clip.rotation !== undefined) {
    const rotate = ['-display_rotation', String(clip.rotation), '-i', raw, '-c', 'copy'];
    run(clip.ffmpeg, ['-v', 'error', '-y', ...rotate, clip.path]);
  }
  return clip.path;
}

function run(file: string, args: string[]): void {
  execFileSync(file, args, { stdio: ['ignore', 'ignore', 'pipe'] });
}
