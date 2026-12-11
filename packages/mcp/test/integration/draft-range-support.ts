/**
 * Set-up for draft-range.int.test.ts: a speech clip with a cut, a hook card, a B-roll clip and
 * a video visual on the mural style, and sinks that hash every RGBA frame render writes.
 */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  buildTimeline,
  ok,
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type Timeline,
} from '@reelsmith/schema';
import { ffmpegPath } from '../real-engine.js';

const run = promisify(execFile);

export const REPO_STYLES = fileURLToPath(new URL('../../../../styles/', import.meta.url));

const SPEECH = [
  'Reelsmith turns a raw phone clip into a finished vertical reel.',
  'Nobody edits by hand anymore, because the engine draws every frame for you.',
  'A draft window shows the same pixels as the final render, only smaller and faster.',
  'Seek anywhere in the timeline and the preview catches up in a few seconds.',
].join(' ');

/**
 * About 20 s of varied speech (macOS `say`) over a moving test picture. Varied on purpose:
 * whisper drops a sentence repeated word for word, so makeSpeechClip's `repeat` gives too few
 * words for these windows.
 */
export async function speechClip(dir: string): Promise<string> {
  const speech = join(dir, 'speech.aiff');
  const out = join(dir, 'speech.mp4');
  await run('say', ['-o', speech, SPEECH]);
  await run(ffmpegPath(), [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30'],
    ...['-i', speech, '-shortest', '-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', '-q:v', '4'],
    ...['-c:a', 'aac', '-b:a', '128k', out],
  ]);
  return out;
}

/** A 3 s moving test picture as an MP4 (mpeg4: test media only, never bundled). */
export async function testClip(dir: string, name: string, size = '720x1280'): Promise<string> {
  const out = join(dir, name);
  await run(ffmpegPath(), [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30`, '-t', '3'],
    ...['-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', '-q:v', '4', out],
  ]);
  return out;
}

/** The mural plan: a cut over words 10–12, a hook card, a B-roll clip and a video visual. */
export function draftPlan(
  analysis: Analysis,
  media: { brollPath: string; videoPath: string },
): EditPlan {
  const word = (i: number) => analysis.transcript.words[i]?.range;
  const cut = { startMs: word(10)?.startMs ?? 0, endMs: word(12)?.endMs ?? 0 };
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
    canvases: ['9:16'],
    cuts: [{ id: 'cut-1', range: cut, reason: 'manual' }],
    captions: { enabled: true, emphasis: [], overrides: [] },
    style: {
      id: 'mural',
      slots: {
        featured: [{ id: 'f-1', anchor: { startWord: 5, endWord: 5 } }],
        hook: { text: 'Draft test', preset: 'pills' },
      },
    },
    broll: [
      { id: 'b-1', path: media.brollPath, anchor: { startWord: 15, endWord: 20 }, layout: 'fit' },
    ],
    visuals: [
      {
        id: 'v-1',
        template: 'video',
        anchor: { startWord: 26, endWord: 31 },
        layout: 'split',
        data: { video: media.videoPath, startMs: 500 },
        theme: 'style-default',
      },
    ],
    audio: {},
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

export interface Window {
  readonly label: string;
  readonly startMs: number;
  readonly endMs: number;
}

function outputOf(timeline: Timeline, i: number): number {
  const found = timeline.words.find((w) => w.i === i);
  if (found === undefined) {
    const kept = timeline.words.map((w) => w.i).join(',');
    throw new Error(`word ${String(i)} is not kept (kept: ${kept})`);
  }
  return found.output.startMs;
}

/** The windows the brief names, in output ms, inside the reel. */
export function draftWindows(plan: EditPlan, analysis: Analysis): Window[] {
  const timeline = buildTimeline(plan, analysis);
  const end = timeline.durationMs;
  const at = (label: string, startMs: number, length: number): Window => {
    const s = Math.max(0, Math.round(startMs));
    return { label, startMs: s, endMs: Math.min(end, s + length) };
  };
  const cutAt = outputOf(timeline, 13);
  return [
    at('start', 0, 6000),
    at('mid caption page', outputOf(timeline, 6) + 120, 6000),
    at('across the cut', cutAt - 2000, 6000),
    at('mid B-roll clip', outputOf(timeline, 15) + 1000, 3000),
    at('mid video visual', outputOf(timeline, 26) + 500, 3000),
    at('inside the hook card', 1000, 3000),
    { label: 'at the end', startMs: Math.round(end - 3000), endMs: Math.floor(end) },
  ];
}

const sha = (frame: Uint8Array): string => createHash('sha256').update(frame).digest('hex');

/** Wraps a sink: every frame's hash (taken before the write, so a reused buffer is safe). */
export function teeSink<S extends { write(frame: Uint8Array): Promise<void> }>(
  sink: S,
  into: { hashes: string[]; first?: Uint8Array },
): S {
  return {
    ...sink,
    write: (frame: Uint8Array) => {
      if (into.hashes.length === 0) into.first = frame.slice();
      into.hashes.push(sha(frame));
      return sink.write(frame);
    },
  };
}

/** A draft sink that encodes nothing: it only hashes the frames render writes. */
export function captureSink(hashes: string[]) {
  return {
    mime: 'video/mp4; codecs="avc1.64002A"',
    write: (frame: Uint8Array) => {
      hashes.push(sha(frame));
      return Promise.resolve();
    },
    close: () => Promise.resolve(ok({ outputPath: '' })),
    abort: () => Promise.resolve(),
  };
}

/** ffprobe of a draft file: its first timestamp and its decoded frame count. */
export async function probeDraft(path: string): Promise<{ startTime: number; frames: number }> {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-count_frames', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=start_time,nb_read_frames', '-of', 'json', path],
  ]);
  const stream = (
    JSON.parse(stdout) as { streams: { start_time: string; nb_read_frames: string }[] }
  ).streams[0];
  return { startTime: Number(stream?.start_time), frames: Number(stream?.nb_read_frames) };
}

/** The audio packets' md5s (no decode): equal lists mean the same AAC stream. */
export async function audioPackets(path: string): Promise<string[]> {
  const { stdout } = await run(
    ffmpegPath(),
    ['-v', 'error', '-i', path, '-map', '0:a', '-c', 'copy', '-f', 'framemd5', '-'],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
}

/**
 * PSNR of the draft's frame 0 against the full render's frame 0 (raw RGBA, `size` WxH) scaled
 * the way the draft encoder scales it.
 */
export async function draftPsnr(req: { draftPath: string; rawPath: string; size: string }) {
  const scaled = 'scale=540:960:flags=area:out_color_matrix=bt709:out_range=tv,format=yuv420p';
  const { stderr } = await run(ffmpegPath(), [
    ...['-hide_banner', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', req.size, '-i', req.rawPath],
    ...['-i', req.draftPath, '-filter_complex'],
    `[0:v]${scaled},format=rgba[ref];[1:v]trim=end_frame=1,format=rgba[d];[d][ref]psnr`,
    ...['-frames:v', '1', '-f', 'null', '-'],
  ]);
  const match = /average:([\d.]+|inf)/u.exec(stderr);
  return match?.[1] === 'inf' ? Infinity : Number(match?.[1]);
}
