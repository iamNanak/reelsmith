// B-roll runs in the render job, on fake pixels: each picture is its own solid colour.
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrollItem, Canvas, EditPlan, RenderReport } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrollMediaMap } from '../src/domain/broll-media.js';
import type { Size } from '../src/domain/geometry.js';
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
