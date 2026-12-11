// Sandwich and grid B-roll in the render job, on fake pixels: each picture is its own solid colour.
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrollItem, Canvas, EditPlan, RenderReport } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrollMediaMap } from '../src/domain/broll-media.js';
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
function media(id: string, count: number): BrollMediaMap {
  const out: Record<string, BrollMediaMap[string]> = {};
  PATHS.slice(0, count).forEach((path, n) => {
    out[n === 0 ? id : `${id}#${String(n)}`] = { kind: 'image', path, width: 1000, height: 1000 };
  });
  return out;
}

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
    layout: 'grid',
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
  options: { at: number; broll: BrollMediaMap; canvas?: Canvas },
): Promise<Run> {
  const colours = Object.fromEntries(PATHS.map((path, n) => [path, COLOURS[n] as Rgba]));
  const decoder = createFakeImageDecoder({}, { colours });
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

/** A pixel near each grid cell's outer corner, clear of the captions. */
const CORNERS = [
  [20, 20],
  [1060, 20],
  [20, 1900],
  [1060, 1900],
] as const;

describe('grid B-roll', { timeout: 300_000 }, () => {
  const grid = planWith({ layout: 'grid', extraPaths: PATHS.slice(1), swapMs: 250 });

  it('fills 2×2 cells with the shots, swapping them all every swapMs', async () => {
    // Words 1..7 start at 800 ms: frame 45 is 700 ms in (tick 2), frame 32 is 266 ms in (tick 1).
    const late = await render(grid, { at: 45, broll: media('m', 6) });
    expect(CORNERS.map(([x, y]) => shot(late, x, y))).toEqual([2, 3, 4, 5]);
    const early = await render(grid, { at: 32, broll: media('m', 6) });
    expect(CORNERS.map(([x, y]) => shot(early, x, y))).toEqual([4, 5, 0, 1]);
  });

  it('keeps the gutter between cells black, not footage', async () => {
    const run = await render(grid, { at: 45, broll: media('m', 6) });
    expect(pixel(run, 539, 20)).toEqual([0, 0, 0, 255]);
    expect(pixel(run, 20, 959)).toEqual([0, 0, 0, 255]);
  });

  it('stacks two full-width cells with cells: 2', async () => {
    const plan = planWith({ layout: 'grid', extraPaths: PATHS.slice(1, 4), cells: 2 });
    const run = await render(plan, { at: 45, broll: media('m', 4) });
    // 4 shots in 2 cells, tick 2: cells show 0+2*2 and 1+2*2, mod 4.
    expect([shot(run, 20, 20), shot(run, 1060, 20)]).toEqual([0, 0]);
    expect([shot(run, 20, 1900), shot(run, 1060, 1900)]).toEqual([1, 1]);
  });
});

describe('sandwich B-roll', { timeout: 300_000 }, () => {
  const sandwich = planWith({ layout: 'sandwich', extraPaths: [PATHS[1] ?? ''] });

  it('draws one picture above and one below a band of the speaker footage', async () => {
    const run = await render(sandwich, { at: 45, broll: media('m', 2) });
    expect(shot(run, 5, 100)).toBe(0);
    expect(shot(run, 5, 600)).toBe(0);
    expect(shot(run, 5, 1880)).toBe(1);
    const band = pixel(run, 5, 700);
    expect(shot(run, 5, 700)).toBe(-1);
    // Footage, opaque: the synthetic frames' blue is 0, 60, 120 or 180.
    expect([0, 60, 120, 180]).toContain(band[2]);
    expect(band[3]).toBe(255);
  });

  it('copies the speaker band from the aimed rows, not the rows behind it', async () => {
    const run = await render(sandwich, { at: 45, broll: media('m', 2) });
    // No face track: the aim is the frame centre, so the band starts 40% of its height above 960.
    const green = pixel(run, 5, 700)[1] ?? 0;
    expect(green).toBeGreaterThan(Math.floor((700 * 255) / 1920));
  });

  it('is drawn as a card on 16:9, which cannot split', async () => {
    const run = await render(
      planWith({ layout: 'sandwich', extraPaths: [PATHS[1] ?? ''] }, ['9:16', '16:9']),
      {
        at: 45,
        broll: media('m', 2),
        canvas: '16:9',
      },
    );
    expect(shot(run, 960, 400)).toBe(0);
  });
});
