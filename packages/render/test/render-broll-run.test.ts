// B-roll runs in the render job, on fake pixels: each picture is its own solid colour.
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrollItem, Canvas, EditPlan, RenderReport } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrollMediaMap } from '../src/domain/broll-media.js';
import type { Size } from '../src/domain/geometry.js';
import { createFfmpegBrollClips, ffmpegPath, writeRampClip } from './fakes/ffmpeg-broll-clips.js';
import { createFakeImageDecoder } from './fakes/fake-image-decoder.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

const MURAL_BROLL = fileURLToPath(new URL('../../../styles/mural/broll.json', import.meta.url));

type Rgba = readonly [number, number, number, number];
/** Blue 250 and up: the synthetic footage only has blue 0, 60, 120 or 180. */
const COLOURS: readonly Rgba[] = [
  [250, 0, 250, 255],
  [0, 250, 250, 255],
  [250, 250, 250, 255],
  [120, 10, 251, 255],
  [10, 120, 252, 255],
  [60, 60, 253, 255],
];
const PATHS = COLOURS.map((_, n) => `/pictures/shot-${String(n)}.png`);

/** Media facts the way mcp files them: the first under the id, the rest under id#n. */
function media(id: string, count: number, size = { width: 1000, height: 1000 }): BrollMediaMap {
  const out: Record<string, BrollMediaMap[string]> = {};
  PATHS.slice(0, count).forEach((path, n) => {
    out[n === 0 ? id : `${id}#${String(n)}`] = { kind: 'image', path, ...size };
  });
  return out;
}

const SQUARE = { width: 1000, height: 1000 };

let stylesDir = '';

beforeAll(() => {
  stylesDir = mkdtempSync(join(tmpdir(), 'reelsmith-broll-multi-'));
  cpSync(join(STYLES_DIR, 'billboard-fixture'), join(stylesDir, 'billboard-fixture'), {
    recursive: true,
  });
  cpSync(MURAL_BROLL, join(stylesDir, 'billboard-fixture', 'broll.json'));
});

afterAll(() => {
  rmSync(stylesDir, { recursive: true, force: true });
});

function planWith(item: Partial<BrollItem>, canvases: Canvas[] = ['9:16']): EditPlan {
  const base: BrollItem = {
    id: 'm',
    path: PATHS[0] ?? '',
    anchor: { startWord: 1, endWord: 7 },
    layout: 'sequence',
    transition: 'none',
  };
  return { ...fixturePlan, canvases, broll: [{ ...base, ...item }] };
}

interface Run {
  readonly frame: Uint8Array;
  readonly report: RenderReport;
  readonly size: { width: number; height: number };
}

/** Renders frames 0..at and keeps the last. */
async function render(
  plan: EditPlan,
  options: { at: number; broll: BrollMediaMap; canvas?: Canvas; picture?: Size },
): Promise<Run> {
  const colours = Object.fromEntries(PATHS.map((path, n) => [path, COLOURS[n] as Rgba]));
  const sizes = Object.fromEntries(PATHS.map((path) => [path, options.picture ?? SQUARE]));
  const decoder = createFakeImageDecoder(sizes, { colours });
  const harness = fakeHarness({ imageDecoder: decoder }, stylesDir);
  const size =
    options.canvas === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
  const sink = recordingSink();
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: options.at + 1, size }),
    sink,
    broll: options.broll,
    ...(options.canvas === undefined ? {} : { canvas: options.canvas }),
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  const frame = sink.last.frame;
  if (frame === undefined) throw new Error('no frame');
  return { frame, report: result.value, size };
}

const pixel = (run: Run, x: number, y: number) => {
  const at = (y * run.size.width + x) * 4;
  return [...run.frame.subarray(at, at + 4)];
};

/** Which picture a pixel shows, or -1 for anything else (footage, black, a caption). */
const shot = (run: Run, x: number, y: number) => {
  const got = pixel(run, x, y);
  return COLOURS.findIndex((c) => c[0] === got[0] && c[1] === got[1] && c[2] === got[2]);
};

const isFootage = (rgba: number[]) => [0, 60, 120, 180].includes(rgba[2] ?? -1) && rgba[3] === 255;

// Words 1..7 start at 800 ms: frame 32 is 266 ms in, frame 45 is 700 ms in.
describe('split-top run', { timeout: 300_000 }, () => {
  const run = planWith({ layout: 'split-top', extraPaths: [PATHS[1] ?? ''], holdMs: 600 });

  it('changes the top picture in turn over the speaker in the bottom half', async () => {
    const early = await render(run, { at: 32, broll: media('m', 2) });
    expect(shot(early, 540, 200)).toBe(0);
    expect(isFootage(pixel(early, 540, 1700))).toBe(true);
    const late = await render(run, { at: 45, broll: media('m', 2) });
    expect(shot(late, 540, 200)).toBe(1);
    expect(isFootage(pixel(late, 540, 1700))).toBe(true);
  });
});

describe('sequence', { timeout: 300_000 }, () => {
  const sequence = planWith({ extraPaths: PATHS.slice(1, 3), holdMs: 600 });
  const wide = { width: 1000, height: 500 };

  it('shows one picture at a time, full width on a white page', async () => {
    const early = await render(sequence, { at: 32, broll: media('m', 3, wide), picture: wide });
    expect([shot(early, 5, 650), shot(early, 1074, 650)]).toEqual([0, 0]);
    expect(pixel(early, 540, 20)).toEqual([255, 255, 255, 255]);
    const late = await render(sequence, { at: 45, broll: media('m', 3, wide), picture: wide });
    expect(shot(late, 540, 650)).toBe(1);
  });

  it('never blows a small picture up past 1.3x: white shows either side', async () => {
    const small = { width: 400, height: 200 };
    const run = await render(sequence, { at: 32, broll: media('m', 3, small), picture: small });
    // 400 wide at 1.3x is 520, centred: 280..800.
    expect([shot(run, 300, 650), shot(run, 780, 650)]).toEqual([0, 0]);
    expect(pixel(run, 260, 650)).toEqual([255, 255, 255, 255]);
    expect(pixel(run, 820, 650)).toEqual([255, 255, 255, 255]);
  });
});

/** Frames the job wrote, kept at the asked indexes. */
async function renderFrames(
  plan: EditPlan,
  options: { until: number; keep: readonly number[]; broll: BrollMediaMap },
): Promise<Map<number, Uint8Array>> {
  const colours = Object.fromEntries(PATHS.map((path, n) => [path, COLOURS[n] as Rgba]));
  const sizes = Object.fromEntries(PATHS.map((path) => [path, SQUARE]));
  const decoder = createFakeImageDecoder(sizes, { colours });
  const harness = fakeHarness(
    { imageDecoder: decoder, brollClips: createFfmpegBrollClips() },
    stylesDir,
  );
  const kept = new Map<number, Uint8Array>();
  const sink = recordingSink();
  const write = sink.write.bind(sink);
  sink.write = (frame) => {
    if (options.keep.includes(sink.hashes.length)) kept.set(sink.hashes.length, frame.slice());
    return write(frame);
  };
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: options.until + 1, size: { width: 1080, height: 1920 } }),
    sink,
    broll: options.broll,
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return kept;
}

/** Ramp clip A is green 200 / blue 40, B green 40 / blue 200; red is 4 × the clip frame. */
const isClip = (rgba: readonly number[], clip: 'A' | 'B') =>
  clip === 'A'
    ? Math.abs((rgba[1] ?? 0) - 200) < 12 && Math.abs((rgba[2] ?? 0) - 40) < 12
    : Math.abs((rgba[1] ?? 0) - 40) < 12 && Math.abs((rgba[2] ?? 0) - 200) < 12;

/** The red (clip frame × 4) mid-way down clip `clip`'s tile on the centre column, and its y. */
function tileRed(frame: Uint8Array, clip: 'A' | 'B'): { red: number; y: number } | undefined {
  const ys: number[] = [];
  for (let y = 0; y < 1920; y += 4) {
    const at = (y * 1080 + 540) * 4;
    if (isClip([...frame.subarray(at, at + 4)], clip)) ys.push(y);
  }
  const y = ys[Math.floor(ys.length / 2)];
  if (y === undefined) return undefined;
  return { red: frame[(y * 1080 + 540) * 4] ?? -1, y };
}

/** tileRed on kept frame `f`; a missing frame or tile is a test failure. */
function redAt(frames: Map<number, Uint8Array>, f: number, clip: 'A' | 'B') {
  const frame = frames.get(f);
  const found = frame === undefined ? undefined : tileRed(frame, clip);
  if (found === undefined) throw new Error(`no clip ${clip} tile on frame ${String(f)}`);
  return found;
}

const clipFacts = (path: string, seconds: number): BrollMediaMap[string] => ({
  kind: 'video',
  path,
  width: 160,
  height: 120,
  durationMs: seconds * 1000,
  fps: { num: 30, den: 1 },
});

describe.skipIf(ffmpegPath === undefined)(
  'collage of video clips (real FFmpeg)',
  { timeout: 300_000 },
  () => {
    let dir = '';
    let longClip = '';
    let shortClip = '';

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'reelsmith-collage-clips-'));
      longClip = writeRampClip(dir, 'a.mp4', { seconds: 3, green: 200, blue: 40 });
      shortClip = writeRampClip(dir, 'b.mp4', { seconds: 1, green: 40, blue: 200 });
    });

    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    const media = (): BrollMediaMap => ({
      c: clipFacts(longClip, 3),
      'c#1': clipFacts(shortClip, 1),
    });

    // Words 1..7: 800–2750 ms. Tile 1 appears at 800 ms (frame 24), tile 2 at 1200 ms (frame 36).
    // With trimStartMs 200 (clip frame 6), tile k's clip frame at output frame f is
    // 6 + f − its first frame: at frame 46 (both fully in) tile 1 shows clip frame 28, tile 2 16.
    it('decodes each tile from trimStartMs as it appears, and holds a short clip', async () => {
      const plan = planWith({
        id: 'c',
        layout: 'collage',
        path: longClip,
        extraPaths: [shortClip],
        trimStartMs: 200,
      });
      const frames = await renderFrames(plan, { until: 90, keep: [46, 60, 75], broll: media() });
      const red = (f: number, clip: 'A' | 'B') => redAt(frames, f, clip);
      expect(red(46, 'A').red).toBeCloseTo(112, -1);
      expect(red(46, 'B').red).toBeCloseTo(64, -1);
      expect(red(60, 'A').red).toBeCloseTo(168, -1);
      expect(red(75, 'A').red).toBeCloseTo(228, -1);
      // b.mp4 has 30 frames: tile 2 reaches its last (red 116) at frame 59, then holds it.
      expect(red(60, 'B').red).toBeCloseTo(116, -1);
      expect(red(75, 'B').red).toBe(red(60, 'B').red);
      expect(red(46, 'A').y).toBeLessThan(red(46, 'B').y);
    });

    it('mixes a picture and a clip, and keeps a held collage playing until the next B-roll', async () => {
      // Words 1..6 end at 2300 ms; the card on word 7 starts at 2350 ms with a 250 ms fade, so
      // the collage (transition none) is held to 2600 ms.
      const collage: BrollItem = {
        id: 'c',
        path: PATHS[0] ?? '',
        anchor: { startWord: 1, endWord: 6 },
        layout: 'collage',
        extraPaths: [longClip],
        transition: 'none',
      };
      const card: BrollItem = {
        id: 'n',
        path: PATHS[1] ?? '',
        anchor: { startWord: 7, endWord: 7 },
        layout: 'card',
        transition: 'fade',
      };
      const plan = { ...fixturePlan, canvases: ['9:16' as const], broll: [collage, card] };
      const broll: BrollMediaMap = {
        c: { kind: 'image', path: PATHS[0] ?? '', ...SQUARE },
        'c#1': clipFacts(longClip, 3),
        n: { kind: 'image', path: PATHS[1] ?? '', ...SQUARE },
      };
      const frames = await renderFrames(plan, { until: 85, keep: [60, 70], broll });
      const at60 = redAt(frames, 60, 'A');
      const at70 = redAt(frames, 70, 'A');
      // Frame 70 (2333 ms) is in the hold: the clip tile still plays, 10 clip frames on.
      expect(at70.red - at60.red).toBeCloseTo(40, -1);
    });
  },
);
