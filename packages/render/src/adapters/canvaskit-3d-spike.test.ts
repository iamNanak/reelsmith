import { describe, expect, it } from 'vitest';
import { SKOTTIE_3D, skottie3dFixture } from '../../test/fixtures/skottie-3d-fixture.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';
import {
  createStage,
  deleteStage,
  loadCanvasKit,
  readRegion,
  toArrayBuffer,
} from './canvaskit-runtime.adapter.js';

/**
 * Spike: does the Skottie in our CanvasKit build (the hook card and cue path,
 * `MakeManagedAnimation`) draw 3D layers and a camera layer? Answers the 3D hero title brief
 * (docs/styles/hero-title-3d-brief.md).
 */
const SIZE = { width: 1080, height: 1920 };
const FULL = { x: 0, y: 0, ...SIZE };

async function latinFont(): Promise<Uint8Array> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const latin = fonts.value.find((font) => font.role === 'latin');
  if (latin === undefined) throw new Error('no bundled latin font');
  return latin.bytes;
}

async function renderFrame(lottie: unknown, frame: number): Promise<Uint8Array> {
  const ck = await loadCanvasKit();
  const stage = createStage(ck, SIZE);
  const assets = { [SKOTTIE_3D.font]: toArrayBuffer(await latinFont()) };
  const anim = ck.MakeManagedAnimation(JSON.stringify(lottie), assets);
  try {
    const canvas = stage.surface.getCanvas();
    canvas.clear(ck.TRANSPARENT);
    anim.seekFrame(frame);
    anim.render(canvas, ck.XYWHRect(0, 0, SIZE.width, SIZE.height));
    return readRegion(stage, canvas, FULL);
  } finally {
    anim.delete();
    deleteStage(stage);
  }
}

type Rgba = readonly [number, number, number, number];

function at(data: Uint8Array, x: number, y: number): Rgba {
  const i = (y * SIZE.width + x) * 4;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
}

const isCard = ([r, g, b, a]: Rgba) => a > 200 && r > 200 && g > 200 && b > 200;
const isTitle = ([r, g, b, a]: Rgba) => a > 200 && r > 150 && g < 100 && b < 120;

/** Card or title pixels: [first, last] x on row `y`, or undefined. */
function rowSpan(data: Uint8Array, y: number, ink = (p: Rgba) => isCard(p) || isTitle(p)) {
  let first: number | undefined;
  let last = -1;
  for (let x = 0; x < SIZE.width; x += 1) {
    if (!ink(at(data, x, y))) continue;
    first ??= x;
    last = x;
  }
  return first === undefined ? undefined : { first, last, width: last - first + 1 };
}

/** Rows the card covers in column `x`. */
function columnHeight(data: Uint8Array, x: number): number {
  let rows = 0;
  for (let y = 0; y < SIZE.height; y += 1)
    if (isCard(at(data, x, y)) || isTitle(at(data, x, y))) rows += 1;
  return rows;
}

function count(data: Uint8Array, ink: (p: Rgba) => boolean): number {
  let n = 0;
  for (let y = 0; y < SIZE.height; y += 2)
    for (let x = 0; x < SIZE.width; x += 2) if (ink(at(data, x, y))) n += 1;
  return n;
}

const MID = SKOTTIE_3D.centre.y - SKOTTIE_3D.cardHeight / 2 + 20;

describe('Skottie 3D layers and camera (spike)', { timeout: 60_000 }, () => {
  it('with a camera at its zoom distance, a card facing it draws at its designed size', async () => {
    const frame = await renderFrame(skottie3dFixture({ camera: true }), 0);
    const span = rowSpan(frame, MID);
    expect(span?.width).toBeGreaterThanOrEqual(SKOTTIE_3D.cardWidth - 4);
    expect(span?.width).toBeLessThanOrEqual(SKOTTIE_3D.cardWidth + 4);
  });

  it('swings the card about Y in perspective: narrower, near edge taller than the far one', async () => {
    const frame = await renderFrame(skottie3dFixture({ camera: true }), 20);
    const span = rowSpan(frame, SKOTTIE_3D.centre.y + 120);
    if (span === undefined) throw new Error('no card on screen');
    // cos 60° = 0.5 of 600 px, give or take the perspective.
    expect(span.width).toBeGreaterThan(240);
    expect(span.width).toBeLessThan(380);
    const left = columnHeight(frame, span.first + 6);
    const right = columnHeight(frame, span.last - 6);
    expect(Math.abs(left - right)).toBeGreaterThan(30);
  });

  it('draws a 3D text layer, and our slot injection still fills it', async () => {
    const filled = injectSlots(skottie3dFixture({ camera: true }), {
      texts: { title: 'HERO' },
      colors: {},
    });
    if (!filled.ok) throw new Error(filled.error.message);
    const flat = await renderFrame(filled.value, 0);
    const turned = await renderFrame(filled.value, 20);
    expect(count(flat, isTitle)).toBeGreaterThan(500);
    expect(count(turned, isTitle)).toBeGreaterThan(100);
    expect(count(turned, isTitle)).toBeLessThan(count(flat, isTitle));
  });

  it('without a camera layer, 3D layers still turn (Skottie default camera)', async () => {
    const flat = await renderFrame(skottie3dFixture({ camera: false }), 0);
    const turned = await renderFrame(skottie3dFixture({ camera: false }), 20);
    const flatSpan = rowSpan(flat, MID);
    const turnedSpan = rowSpan(turned, SKOTTIE_3D.centre.y + 120);
    expect(flatSpan?.width).toBeGreaterThan(560);
    expect(turnedSpan?.width).toBeLessThan((flatSpan?.width ?? 0) * 0.7);
  });

  it('works inside a precomp with its own camera, the cue-template shape', async () => {
    const lottie = skottie3dFixture({ camera: true, precomp: true });
    const filled = injectSlots(lottie, { texts: { title: 'HERO' }, colors: {} });
    if (!filled.ok) throw new Error(filled.error.message);
    const flat = await renderFrame(filled.value, 0);
    const turned = await renderFrame(filled.value, 20);
    expect(rowSpan(flat, MID)?.width).toBeGreaterThanOrEqual(SKOTTIE_3D.cardWidth - 4);
    expect(rowSpan(turned, SKOTTIE_3D.centre.y + 120)?.width).toBeLessThan(380);
    expect(count(flat, isTitle)).toBeGreaterThan(500);
  });
});
