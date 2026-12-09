import { describe, expect, it } from 'vitest';
import { BOX_FIXTURE, hookBoxFixture } from '../../test/fixtures/hook-box-fixture.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';
import {
  createStage,
  deleteStage,
  loadCanvasKit,
  readRegion,
  toArrayBuffer,
} from './canvaskit-runtime.adapter.js';

const SIZE = { width: 1080, height: 1920 };
const FULL = { x: 0, y: 0, ...SIZE };

type Json = Record<string, unknown>;

async function latinFont(): Promise<Uint8Array> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const latin = fonts.value.find((font) => font.role === 'latin');
  if (latin === undefined) throw new Error('no bundled latin font');
  return latin.bytes;
}

/** Renders one frame of `lottie` with Skottie onto a full 1080×1920 transparent frame. */
async function renderFrame(lottie: unknown, frame: number): Promise<Uint8Array> {
  const ck = await loadCanvasKit();
  const stage = createStage(ck, SIZE);
  const assets = { [BOX_FIXTURE.font]: toArrayBuffer(await latinFont()) };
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

function pixel(data: Uint8Array, x: number, y: number): number[] {
  const at = (y * SIZE.width + x) * 4;
  return [...data.slice(at, at + 4)];
}

/** [first, last] x on row `y` whose pixel is opaque, or undefined when the row is empty. */
function inkSpan(data: Uint8Array, y: number): [number, number] | undefined {
  let first: number | undefined;
  let last = -1;
  for (let x = 0; x < SIZE.width; x += 1) {
    if ((pixel(data, x, y)[3] ?? 0) < 128) continue;
    first ??= x;
    last = x;
  }
  return first === undefined ? undefined : [first, last];
}

function alphaIn(data: Uint8Array, rows: readonly [number, number]): number {
  let sum = 0;
  for (let y = rows[0]; y < rows[1]; y += 1) {
    for (let x = 0; x < SIZE.width; x += 1) sum += pixel(data, x, y)[3] ?? 0;
  }
  return sum;
}

/** The `rc` item and fill of plate layer `index` in the fixture (layers 1 and 3). */
function plate(lottie: Json, index: number): { rect: Json; fill: Json; layer: Json } {
  const layer = (lottie.layers as Json[])[index] as Json;
  const items = ((layer.shapes as Json[])[0] as Json).it as Json[];
  return { layer, rect: items[0] as Json, fill: items[1] as Json };
}

/** Middle rows of each plate, away from the rounded corners (the text is narrower). */
const ROW1 = BOX_FIXTURE.line1.y;
const ROW2 = BOX_FIXTURE.line2.y;

/**
 * Spike for the hook card (plan section 12): does Skottie keep a rectangle centred when only its
 * size changes, does a `color:` fill edit change the drawn colour, and how is a plate hidden
 * cleanly? Raw JSON edits here, independent of injectSlots.
 */
describe('Skottie box spike', () => {
  it('draws the designed plate centred on its position', async () => {
    const data = await renderFrame(hookBoxFixture(), 15);
    expect(inkSpan(data, ROW1)).toEqual([340, 739]);
    expect(pixel(data, 350, ROW1)).toEqual([255, 0, 0, 255]);
  });

  it('keeps the plate centred when only its static size changes', async () => {
    const lottie = hookBoxFixture();
    plate(lottie, 1).rect.s = { a: 0, k: [600, 120] };
    const data = await renderFrame(lottie, 15);
    expect(inkSpan(data, ROW1)).toEqual([240, 839]);
  });

  it('keeps the plate centred when keyframed sizes are scaled', async () => {
    const lottie = hookBoxFixture();
    const keys = (plate(lottie, 3).rect.s as Json).k as Json[];
    for (const key of keys) key.s = [((key.s as number[])[0] ?? 0) * 1.5, 120];
    expect(inkSpan(await renderFrame(lottie, 15), ROW2)).toEqual([240, 839]);
    const growing = inkSpan(await renderFrame(lottie, 5), ROW2);
    expect(growing).toBeDefined();
    const [left = 0, right = 0] = growing ?? [];
    expect(Math.abs(left + right + 1 - 2 * 540)).toBeLessThanOrEqual(1);
  });

  it('draws the colour written into a color: fill', async () => {
    const lottie = hookBoxFixture();
    plate(lottie, 1).fill.c = { a: 0, k: [0, 1, 0, 1] };
    expect(pixel(await renderFrame(lottie, 15), 350, ROW1)).toEqual([0, 255, 0, 255]);
  });

  it('hides a plate cleanly with layer opacity 0 or a zero width', async () => {
    const hidden = hookBoxFixture();
    plate(hidden, 1).layer.ks = { ...(plate(hidden, 1).layer.ks as Json), o: { a: 0, k: 0 } };
    const zero = hookBoxFixture();
    plate(zero, 1).rect.s = { a: 0, k: [0, 120] };
    const band = [BOX_FIXTURE.line1.y - 70, BOX_FIXTURE.line1.y - 40] as const;
    expect(alphaIn(await renderFrame(hidden, 15), band)).toBe(0);
    expect(alphaIn(await renderFrame(zero, 15), band)).toBe(0);
  });

  it('draws nothing for an empty text layer', async () => {
    const lottie = hookBoxFixture();
    const layer = (lottie.layers as Json[])[0] as Json;
    const keys = ((layer.t as Json).d as Json).k as Json[];
    (keys[0]?.s as Json).t = '';
    plate(lottie, 1).layer.ks = { ...(plate(lottie, 1).layer.ks as Json), o: { a: 0, k: 0 } };
    const band = [BOX_FIXTURE.line1.y - 80, BOX_FIXTURE.line1.y + 80] as const;
    expect(alphaIn(await renderFrame(hookBoxFixture(), 15), band)).toBeGreaterThan(0);
    expect(alphaIn(await renderFrame(lottie, 15), band)).toBe(0);
  });
});

/** An After Effects Fill effect (Bodymovin ty 21, seven params; colour is param 2). */
function fillEffect(rgba: number[]): Json {
  const param = (ty: number, k: unknown) => ({ ty, nm: 'p', v: { a: 0, k } });
  return {
    ty: 21,
    nm: 'color:plate',
    ef: [
      param(10, 0),
      param(7, 0),
      param(2, rgba),
      param(7, 0),
      param(0, 0),
      param(0, 0),
      param(0, 1),
    ],
  };
}

function filled(lottie: unknown, values: Parameters<typeof injectSlots>[1]): unknown {
  const result = injectSlots(lottie, values);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('Skottie draws what injectSlots writes', () => {
  it('fits, recolours and hides plates and empties unused lines', async () => {
    const lottie = filled(hookBoxFixture(), {
      texts: { 'line-1': 'HELLO', 'line-2': '' },
      colors: { plate: '#00FF00' },
      boxes: { 'line-1': { textWidthPx: 500, designedTextWidthPx: 300 }, 'line-2': 'hidden' },
    });
    const data = await renderFrame(lottie, 15);
    expect(inkSpan(data, ROW1)).toEqual([240, 839]);
    expect(pixel(data, 250, ROW1)).toEqual([0, 255, 0, 255]);
    const band = [BOX_FIXTURE.line2.y - 80, BOX_FIXTURE.line2.y + 80] as const;
    expect(alphaIn(data, band)).toBe(0);
  });

  it('recolours a layer through a color: Fill effect', async () => {
    const lottie = hookBoxFixture();
    plate(lottie, 1).layer.ef = [fillEffect([0, 0, 1, 1])];
    expect(pixel(await renderFrame(lottie, 15), 350, ROW1)).toEqual([0, 0, 255, 255]);
    const green = filled(lottie, { texts: {}, colors: { plate: '#00FF00' } });
    expect(pixel(await renderFrame(green, 15), 350, ROW1)).toEqual([0, 255, 0, 255]);
  });
});
