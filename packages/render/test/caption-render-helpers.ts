import { writeFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { canvasSize, type EditPlan } from '@reelsmith/schema';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createNapiSurface } from '../src/adapters/napi-surface.adapter.js';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

/** Caption preset renders on the real engine (CanvasKit captions, napi frames) at 9:16. */
export const SIZE = canvasSize('9:16');

/** The fixture plan in the presets fixture style with `preset`, and plan emphasis if given. */
export function presetPlan(preset: string, emphasis?: number[]): EditPlan {
  const captions = { ...fixturePlan.captions, preset };
  return {
    ...fixturePlan,
    style: { ...fixturePlan.style, id: 'presets-fixture' },
    captions: emphasis === undefined ? captions : { ...captions, emphasis },
  };
}

export interface RenderOptions {
  readonly stylesDir?: string;
  /** Frames rendered at 30 fps (default 21: the last one is at 667 ms). */
  readonly frameCount?: number;
}

/** Renders the plan; returns the last frame, the caption paint it shows and the report. */
export async function lastFrame(plan: EditPlan, options: RenderOptions = {}) {
  const paints: CaptionPaint[] = [];
  const harness = fakeHarness(
    {
      createPainter: async (painterOptions) => {
        const painter = await createCanvasKitPainter(painterOptions);
        return {
          ...painter,
          paintCaption: (paint: CaptionPaint) => {
            paints.push(paint);
            return painter.paintCaption(paint);
          },
        };
      },
      createSurface: (size) => createNapiSurface(size),
      skipSpeakerOverOwnFootage: false,
    },
    options.stylesDir ?? STYLES_DIR,
  );
  const sink = recordingSink();
  const frameCount = options.frameCount ?? 21;
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount, mask: false }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  if (sink.last.frame === undefined) throw new Error('no frame');
  return { frame: sink.last.frame, paint: paints.at(-1), report: result.value };
}

export function pixel(frame: Uint8Array, x: number, y: number): number[] {
  const at = (Math.round(y) * SIZE.width + Math.round(x)) * 4;
  return [frame[at] ?? -1, frame[at + 1] ?? -1, frame[at + 2] ?? -1];
}

export function isColour(rgb: readonly number[], want: readonly number[], tolerance = 2): boolean {
  return want.every((value, i) => Math.abs((rgb[i] ?? -999) - value) <= tolerance);
}

/** '#RRGGBB' as [r, g, b]. */
export function rgbOf(hex: string): number[] {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** A copy of the presets fixture (in a new temp folder) with extra presets; returns the folder. */
export async function fixtureWithPresets(
  extra: Record<string, unknown>,
  made: string[],
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-presets-'));
  made.push(dir);
  await cp(join(STYLES_DIR, 'presets-fixture'), join(dir, 'presets-fixture'), { recursive: true });
  const path = join(dir, 'presets-fixture', 'captions.json');
  const json = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  const presets = { ...(json.presets as object), ...extra };
  await writeFile(path, JSON.stringify({ ...json, presets }));
  return dir;
}

/** Writes an RGBA frame as `<dir>/<name>` (PNG). */
export function saveStill(frame: Uint8Array, dir: string, name: string): void {
  const image = createCanvas(SIZE.width, SIZE.height);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  image.getContext('2d').putImageData(new ImageData(clamped, SIZE.width, SIZE.height), 0, 0);
  writeFileSync(join(dir, name), image.toBuffer('image/png'));
}
