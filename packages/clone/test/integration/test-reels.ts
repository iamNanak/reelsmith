// Builds small test reels with ffmpeg's lavfi sources, so the integration tests need no
// downloaded footage: three flat noisy shots (hard cuts every 4 s), a striped "caption" bar
// centred at 436/640 of the height, and a 1 kHz tick on every beat.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const REEL_CAPTION_Y = 436 / 640;

const shot = (colour: string, seconds: number): string[] => [
  '-f',
  'lavfi',
  '-i',
  `color=c=${colour}:s=360x640:r=30:d=${String(seconds)}`,
];

const ticks = (bpm: number, seconds: number): string =>
  `aevalsrc='0.7*sin(2*PI*1000*t)*exp(-40*mod(t,${String(60 / bpm)}))':s=44100:d=${String(seconds)}`;

const graph = (seconds: number): string =>
  [
    '[0][1][2]concat=n=3:v=1:a=0,noise=alls=12:allf=t[bg]',
    `color=c=black:s=252x24:r=30:d=${String(seconds)},format=gray,` +
      "geq=lum='if(between(mod(X,5),1,2),245,15)'[cap]",
    '[bg][cap]overlay=54:424:shortest=1,format=yuv420p[v]',
  ].join(';');

/** A 9:16 reel of three 4 s shots with captions and a beat at `bpm`. */
export function makeReel(ffmpeg: string, options: { dir: string; name: string; bpm: number }) {
  const path = join(options.dir, `${options.name}.mp4`);
  const args = ['-nostdin', '-v', 'error', '-y'];
  args.push(...shot('0x203050', 4), ...shot('0xd0a060', 4), ...shot('0xa08050', 4));
  args.push('-f', 'lavfi', '-i', ticks(options.bpm, 12), '-filter_complex', graph(12));
  args.push('-map', '[v]', '-map', '3:a', '-c:v', 'mpeg4', '-q:v', '3', '-c:a', 'aac');
  args.push('-shortest', path);
  execFileSync(ffmpeg, args);
  return path;
}

/** Two seconds of a plain tone with no picture. */
export function makeAudioOnly(ffmpeg: string, dir: string): string {
  const path = join(dir, 'voice.m4a');
  const args = ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=2'];
  execFileSync(ffmpeg, [...args, '-c:a', 'aac', path]);
  return path;
}
