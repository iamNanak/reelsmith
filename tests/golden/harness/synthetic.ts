// Deterministic test clips made from ffmpeg's built-in sources (lavfi), so CI needs no media files.
// Pure argument builders only; running ffmpeg is the runner's job (run-tool.ts).
import { join } from 'node:path';
import type { TimeRange } from '@reelsmith/schema';

export type SyntheticId = 'av-sync' | 'speech-silences' | 'landscape' | 'no-audio';

export interface SyntheticClip {
  readonly id: SyntheticId;
  readonly file: string;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly hasAudio: boolean;
  /** Source times of each white flash frame, each with a 1-frame beep at the same instant. */
  readonly markersMs: readonly number[];
  /** Source spans that carry the speech-like tone; everything else is digital silence. */
  readonly speechMs: readonly TimeRange[];
  /** lavfi video source graph. */
  readonly video: string;
  /** lavfi audio source graph; undefined for a clip without audio. */
  readonly audio: string | undefined;
}

const FPS = 30;
const SAMPLE_RATE = 48_000;

function seconds(ms: number): string {
  return String(ms / 1000);
}

function testPattern(size: string, durationMs: number): string {
  return `testsrc2=s=${size}:r=${String(FPS)}:d=${seconds(durationMs)}`;
}

/** Black frames with one full white frame at 0.5 s, 1.5 s, 2.5 s, ... */
function flashVideo(durationMs: number): string {
  const offsetFrames = FPS / 2;
  const black = `color=c=black:s=1080x1920:r=${String(FPS)}:d=${seconds(durationMs)}`;
  const flash = `eq(mod(n+${String(offsetFrames)},${String(FPS)}),0)`;
  return `${black},drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='${flash}'`;
}

/** A 1 kHz beep lasting one video frame at 0.5 s, 1.5 s, 2.5 s, ... */
function beepAudio(durationMs: number): string {
  const tone = `if(lt(mod(t+0.5,1),1/${String(FPS)}),0.5*sin(2*PI*1000*t),0)`;
  return `aevalsrc='${tone}':s=${String(SAMPLE_RATE)}:d=${seconds(durationMs)}`;
}

/** A 220 Hz tone with a 4 Hz syllable wobble, switched on only inside the speech spans. */
function speechAudio(durationMs: number, spans: readonly TimeRange[]): string {
  const gate = spans
    .map((span) => `between(t,${seconds(span.startMs)},${seconds(span.endMs)})`)
    .join('+');
  const voice = `0.3*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*4*t))*(${gate})`;
  return `aevalsrc='${voice}':s=${String(SAMPLE_RATE)}:d=${seconds(durationMs)}`;
}

function sineAudio(durationMs: number): string {
  return `sine=f=440:sample_rate=${String(SAMPLE_RATE)}:d=${seconds(durationMs)}`;
}

const SPEECH_SPANS: readonly TimeRange[] = [
  { startMs: 500, endMs: 2000 },
  { startMs: 2800, endMs: 4500 },
  { startMs: 6000, endMs: 7500 },
];

const base = { fps: FPS, markersMs: [], speechMs: [] } as const;

export const SYNTHETIC_CLIPS: readonly SyntheticClip[] = [
  {
    ...base,
    id: 'av-sync',
    file: 'av-sync.mp4',
    durationMs: 5000,
    width: 1080,
    height: 1920,
    hasAudio: true,
    markersMs: [500, 1500, 2500, 3500, 4500],
    video: flashVideo(5000),
    audio: beepAudio(5000),
  },
  {
    ...base,
    id: 'speech-silences',
    file: 'speech-silences.mp4',
    durationMs: 8000,
    width: 1080,
    height: 1920,
    hasAudio: true,
    speechMs: SPEECH_SPANS,
    video: testPattern('1080x1920', 8000),
    audio: speechAudio(8000, SPEECH_SPANS),
  },
  {
    ...base,
    id: 'landscape',
    file: 'landscape.mp4',
    durationMs: 3000,
    width: 1920,
    height: 1080,
    hasAudio: true,
    video: testPattern('1920x1080', 3000),
    audio: sineAudio(3000),
  },
  {
    ...base,
    id: 'no-audio',
    file: 'no-audio.mp4',
    durationMs: 3000,
    width: 1080,
    height: 1920,
    hasAudio: false,
    video: testPattern('1080x1920', 3000),
    audio: undefined,
  },
];

const VIDEO_CODEC = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '30'];
const AUDIO_CODEC = ['-flags:a', '+bitexact', '-c:a', 'aac', '-b:a', '128k'];

/** ffmpeg arguments that write the clip to `<outDir>/<clip.file>`, replacing any old copy. */
export function syntheticArgs(clip: SyntheticClip, outDir: string): string[] {
  const audioInput = clip.audio === undefined ? [] : ['-f', 'lavfi', '-i', clip.audio];
  const audioOutput = clip.audio === undefined ? ['-an'] : AUDIO_CODEC;
  return [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', clip.video],
    ...audioInput,
    ...['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact'],
    ...VIDEO_CODEC,
    ...audioOutput,
    ...['-t', seconds(clip.durationMs)],
    join(outDir, clip.file),
  ];
}
