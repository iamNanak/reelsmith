import { canvasSize, ok, type Analysis, type Timeline } from '@reelsmith/schema';
import type { FrameReading, ProcessRunner } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { BAR_SAMPLES, barSampleSize } from '../domain/bar-sample.js';
import { rgbaFrameBytes } from '../domain/canvas.js';
import type { ProbeFacts } from '../domain/probe-facts.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { OutputFs } from '../ports/output-fs.port.js';
import { openSourceFrames, type RgbaFrame } from './open-source-frames.js';
import type { ReelDeps } from './output-checks.js';

/*
 * Blur-fill through openSourceFrames: a 1080×1920 clip whose picture is a 1080×608 band on
 * white (the real case), face right of centre. The sample run returns white-barred frames.
 */

const rate = { num: 10, den: 1 };
const FRAMES = 10;
const FRAME_BYTES = rgbaFrameBytes(canvasSize('9:16'));
const DISPLAY = { width: 1080, height: 1920 };
const analysis = {
  media: { path: '/c.mp4', frameRate: rate },
  masks: { person: 'ready' },
} as unknown as Analysis;
const timeline: Timeline = {
  durationMs: 1000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 }],
  words: [],
};
const source: ProbeFacts = {
  formatName: 'mov,mp4',
  durationMs: 1000,
  video: {
    codec: 'h264',
    ...DISPLAY,
    displayWidth: 1080,
    displayHeight: 1920,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    colorSpace: 'bt709',
  },
};
/** Face centre at x 0.6 of the frame, vertically in the middle of the band. */
const track = {
  version: 1,
  samples: Array.from({ length: FRAMES }, (_, n) => ({
    atMs: n * 100,
    box: { x: 0.55, y: 0.45, w: 0.1, h: 0.1 },
  })),
};

/** BAR_SAMPLES gray frames at sample size: white rows above 164 and from 316, picture between. */
function barredSamples(): Uint8Array {
  const size = barSampleSize(DISPLAY);
  const frame = new Uint8Array(size.width * size.height);
  for (let y = 0; y < size.height; y += 1) {
    const bar = y < 164 || y >= 316;
    for (let x = 0; x < size.width; x += 1) {
      frame[y * size.width + x] = bar ? 252 : 40 + ((x * 5 + y * 3) % 150);
    }
  }
  const all = new Uint8Array(frame.length * BAR_SAMPLES);
  for (let k = 0; k < BAR_SAMPLES; k += 1) all.set(frame, k * frame.length);
  return all;
}

function fakeDeps() {
  const commands: (readonly string[])[] = [];
  const spawnFrames = (cmd: { args: readonly string[] }): FrameReading => {
    commands.push(cmd.args);
    async function* frames() {
      for (let i = 0; i < FRAMES; i += 1) yield await Promise.resolve(new Uint8Array(FRAME_BYTES));
    }
    const done = () => Promise.resolve(ok({ exitCode: 0, stderrTail: '', partialBytes: 0 }));
    return { frames, done };
  };
  const run = () => Promise.resolve(ok({ exitCode: 0, stdout: barredSamples(), stderrTail: '' }));
  const deps: ReelDeps = {
    runner: { spawnFrames, run } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe: () => Promise.resolve(ok(source)) },
    fs: {} as OutputFs,
    assets: {} as AssetLibrary,
    faceTracks: { read: () => Promise.resolve(ok(track)) },
  };
  return { deps, commands };
}

async function open(req: { faceTrackPath?: string; maskPath?: string }) {
  const { deps, commands } = fakeDeps();
  const opened = openSourceFrames(deps, { analysis, timeline, ...req });
  if (!opened.ok) throw new Error(opened.error.message);
  const crops = await opened.value.crops();
  const frames: RgbaFrame[] = [];
  for await (const frame of opened.value.frames()) frames.push(frame);
  const args = commands[0] ?? [];
  return { crops, frames, graph: args[args.indexOf('-filter_complex') + 1] ?? '' };
}

/** Where a display point (fractions) lands on the canvas through a frame's crop. */
const land = (crop: RgbaFrame['crop'], u: number, v: number) =>
  crop === undefined ? undefined : { x: u * crop.width - crop.x, y: v * crop.height - crop.y };

describe('openSourceFrames on a letterboxed clip', () => {
  it('blur-fills: the band cut once, the picture over the blurred backdrop', async () => {
    const { graph } = await open({ faceTrackPath: '/t.json' });
    expect(graph).toContain('crop=w=1080:h=600:x=0:y=660,split=2');
    expect(graph).toContain('gblur=sigma=4');
    expect(graph).toContain('[fill_backdrop3][fill_picture2]overlay=x=0:y=360[fill4]');
    expect(graph).toMatch(/\[fill4\]format=rgba\[video5\]$/);
  });

  it('follows the face sideways and gives every frame the crop render maps faces through', async () => {
    const { crops, frames } = await open({ faceTrackPath: '/t.json' });
    expect(crops).toEqual(frames.map((frame) => frame.crop));
    const face = land(frames[0]?.crop, 0.6, 0.5);
    // The face centre sits at the middle of the canvas width, inside the sharp picture.
    expect(face?.x).toBeCloseTo(540, -1);
    expect(face?.y).toBeGreaterThan(360);
    expect(face?.y).toBeLessThan(360 + 1200);
  });

  it('frames the centre of the band without a face track, still with crops', async () => {
    const { crops, frames } = await open({});
    expect(crops).toHaveLength(FRAMES);
    expect(land(frames[0]?.crop, 0.5, 0.5)?.x).toBeCloseTo(540);
  });

  it('gives the person mask the same cut and fit, black on the backdrop', async () => {
    const { graph } = await open({ faceTrackPath: '/t.json', maskPath: '/m.mkv' });
    expect(graph).toContain('crop=w=1080:h=600:x=0:y=660,scale=w=2160:h=1200');
    expect(graph).toContain('pad=w=1080:h=1920:x=0:y=360:color=black');
  });
});
