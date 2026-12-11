/*
 * Ported from MakeMyClip/editor src/timeline/interchange-layout.ts (MIT, Copyright (c) 2026
 * MakeMyClip; full notice in ./LICENSE). Modified for Reelsmith: our exact FrameRate in, no
 * node imports (file URLs built by hand), only the helpers the project export uses.
 */
import type { FrameRate } from '@reelsmith/schema';

/** A rate as editors count it: frame duration `frameNum/frameDen` s, timecode base, NTSC. */
export interface EditorRate {
  readonly frameNum: number;
  readonly frameDen: number;
  /** Whole-number rate timecode counts in (30 for 29.97). */
  readonly timebase: number;
  /** Whether the real rate is `timebase × 1000/1001`. */
  readonly ntsc: boolean;
}

/** Our fps fraction (30000/1001) as an editor rate (frame duration 1001/30000 s, base 30). */
export function editorRate(rate: FrameRate): EditorRate {
  const ntsc = rate.den === 1001 && rate.num % 1000 === 0;
  const timebase = ntsc ? rate.num / 1000 : Math.max(1, Math.round(rate.num / rate.den));
  return { frameNum: rate.den, frameDen: rate.num, timebase, ntsc };
}

/** Rational seconds, as FCPXML writes time. */
export interface Rational {
  readonly n: number;
  readonly d: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x === 0 ? 1 : x;
}

/** `frames` frames at `rate`, as rational seconds. */
function framesTime(frames: number, rate: EditorRate): Rational {
  return { n: frames * rate.frameNum, d: rate.frameDen };
}

/** FCPXML time: reduced `n/ds`, or `ns` when whole. */
export function formatTime(t: Rational): string {
  const g = gcd(t.n, t.d);
  const n = t.n / g;
  const d = t.d / g;
  return d === 1 ? `${String(n)}s` : `${String(n)}/${String(d)}s`;
}

/** `frames` at `rate` as FCPXML time text. */
export function frameTimeText(frames: number, rate: EditorRate): string {
  return formatTime(framesTime(frames, rate));
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Attributes as ` key="value"` pairs, skipping undefined ones. */
export function attrs(values: Readonly<Record<string, string | number | undefined>>): string {
  return Object.entries(values)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join('');
}

/** `<name>value</name>`, the value escaped. */
export function tag(name: string, value: string | number): string {
  const text = typeof value === 'number' ? String(value) : escapeXml(value);
  return `<${name}>${text}</${name}>`;
}

/** A file's name without folder or extension. */
export function mediaName(path: string): string {
  const file = path.split(/[\\/]/).pop() ?? path;
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
}

/** A file's name with its extension. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The path part of a file URL: `/a b/c.mp4` → `/a%20b/c.mp4`, `C:\x\y` → `/C:/x/y`. */
export function fileUrlPath(path: string): string {
  const slashed = path.replace(/\\/g, '/');
  const rooted = slashed.startsWith('/') ? slashed : `/${slashed}`;
  return rooted
    .split('/')
    .map((part) => (/^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join('/');
}

/** `file:///a%20b/c.mp4`: FCPXML's media-rep src. */
export function fileUrl(path: string): string {
  return `file://${fileUrlPath(path)}`;
}
