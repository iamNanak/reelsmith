// Stages in the render job, on fake pixels: the speaker shrunk onto a blurred backdrop.
import { mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EditPlan, Stage } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrollMediaMap } from '../src/domain/broll-media.js';
import type { ImageSource } from '../src/ports/display-list-painter.port.js';
import { createFakeImageDecoder } from './fakes/fake-image-decoder.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

const MURAL_BROLL = fileURLToPath(new URL('../../../styles/mural/broll.json', import.meta.url));
const PICTURE = [20, 200, 250, 255] as const;
const PATH = '/pictures/shop.png';
const MEDIA: BrollMediaMap = { shop: { kind: 'image', path: PATH, width: 100, height: 100 } };
/** 1500 ms at 30 fps: inside words 1..7. */
const AT = 45;
const SIZE = { width: 1080, height: 1920 };

const IMAGES: ImageSource = {
  image: (ref) =>
    ref === PATH ? { width: 1, height: 1, data: new Uint8Array(PICTURE) } : undefined,
};

let stylesDir = '';

beforeAll(() => {
  stylesDir = mkdtempSync(join(tmpdir(), 'reelsmith-stage-'));
  cpSync(join(STYLES_DIR, 'billboard-fixture'), join(stylesDir, 'billboard-fixture'), {
    recursive: true,
  });
  cpSync(MURAL_BROLL, join(stylesDir, 'billboard-fixture', 'broll.json'));
});

afterAll(() => {
  rmSync(stylesDir, { recursive: true, force: true });
});

function withStage(stage: Partial<Stage> = {}): EditPlan {
  const broll = [
    { id: 'shop', path: PATH, anchor: { startWord: 13, endWord: 15 }, layout: 'full' as const },
  ];
  const on: Stage = { id: 's1', anchor: { startWord: 1, endWord: 7 }, ...stage };
  return { ...fixturePlan, broll, stages: [on] };
}

async function render(plan: EditPlan) {
  const decoder = createFakeImageDecoder({}, { colour: PICTURE });
  const harness = fakeHarness({ imageDecoder: decoder, images: IMAGES }, stylesDir);
  const sink = recordingSink();
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: AT + 1, size: SIZE }),
    sink,
    broll: MEDIA,
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  const frame = sink.last.frame;
  if (frame === undefined) throw new Error('no frame');
  const pixel = (x: number, y: number) => [
    ...frame.subarray((y * 1080 + x) * 4, (y * 1080 + x) * 4 + 3),
  ];
  return { pixel, decoder, report: result.value };
}

describe('render job: stages', { timeout: 300_000 }, () => {
  it('stands the speaker on plain white by default, decoding nothing', async () => {
    const run = await render(withStage());
    expect(run.pixel(540, 100)).toEqual([255, 255, 255]);
    expect(run.decoder.backdrops).toHaveLength(0);
  });

  it('blurs (opt-in) the nearest picture behind the speaker, darkened 40 %', async () => {
    const run = await render(withStage({ backdrop: 'broll' }));
    const dark = PICTURE.slice(0, 3).map((v) => Math.round(v * 0.6));
    expect(run.pixel(540, 100)).toEqual(dark);
    expect(run.decoder.backdrops[0]).toMatchObject({ size: SIZE, blurPx: 60, darken: 0.4 });
  });

  it('shrinks the speaker to 60 % at the bottom centre', async () => {
    const run = await render(withStage({ speaker: { position: 'center', scale: 0.6 } }));
    // Frame point (540, 587) lands at (540, 1120): its footage colour, not the backdrop's.
    const [r, g] = run.pixel(540, 1120);
    expect(r).toBeGreaterThanOrEqual(126);
    expect(r).toBeLessThanOrEqual(128);
    expect(g).toBeGreaterThanOrEqual(76);
    expect(g).toBeLessThanOrEqual(78);
  });

  it('keeps the speaker’s own frame (black here: the fake cannot blur) on backdrop speaker', async () => {
    const run = await render(withStage({ backdrop: 'speaker' }));
    expect(run.pixel(540, 100)).toEqual([0, 0, 0]);
    expect(run.decoder.backdrops).toHaveLength(0);
  });
});
