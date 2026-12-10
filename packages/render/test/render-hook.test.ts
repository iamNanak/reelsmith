import { mkdirSync, writeFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { canvasSize, ok, type Canvas, type EditPlan, type PlanIssue } from '@reelsmith/schema';
import { afterAll, describe, expect, it } from 'vitest';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createNapiSurface } from '../src/adapters/napi-surface.adapter.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import { safeBox, type Rect, type Size } from '../src/domain/geometry.js';
import type { FaceTrackSource } from '../src/ports/face-track-source.port.js';
import { presetPlan } from './caption-render-helpers.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, job, STYLES_DIR } from './render-harness.js';

/**
 * The hook card wired into the real engine (decision 0013; hook card plan 8, edge cases 17,
 * 21–25, 27, 28): drawn in front of the speaker, placed by its line count, the face and the
 * captions, captions hidden while it shows. The presets fixture's stand-in `pills` preset:
 * plates 124 px tall, line step 132, designed block centre 959 (slot contract, "Placement
 * convention"), positions upper 520, middle 860, top 330.
 */
const LIME = [198, 255, 0];
/** Lime above the footage's own lime corner (rows ≥ 1890 on frame 0). */
const LIME_ABOVE = { rgb: LIME, belowY: 1700 };
const LONG = 'Why nobody tells you this about sleep and running';
const made: string[] = [];

afterAll(async () => {
  await Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true })));
});

function hookPlan(hook: Record<string, unknown>, extra: Partial<EditPlan> = {}): EditPlan {
  const plan = presetPlan('two-lines');
  return { ...plan, ...extra, style: { ...plan.style, slots: { ...plan.style.slots, hook } } };
}

/** A face track with the head box at `y` (share of the source height) the whole clip. */
function faceAt(y: number): FaceTrackSource {
  const samples = Array.from({ length: 90 }, (_, i) => ({
    atMs: i * 100,
    box: { x: 0.35, y, w: 0.3, h: 0.12 },
  }));
  return { read: () => Promise.resolve(ok({ version: 1, samples })) };
}

interface RenderOptions {
  readonly canvas?: Canvas;
  readonly frameCount?: number;
  readonly keep?: readonly number[];
  readonly mask?: boolean;
  readonly faceTracks?: FaceTrackSource;
  readonly stylesDir?: string;
}

/** Renders on the real engine; returns kept frames, every hash, hook dests and the report. */
async function render(plan: EditPlan, options: RenderOptions = {}) {
  const canvas = options.canvas ?? '9:16';
  const stylesDir = options.stylesDir ?? STYLES_DIR;
  const styles = createFsStyleSource({ stylesDir });
  const dests: Rect[] = [];
  const harness = fakeHarness(
    {
      styles,
      validateStyleSlots: createValidateStyleSlots({ styles, validator: createAjvSlotValidator() }),
      createPainter: async (painterOptions) => {
        const painter = await createCanvasKitPainter(painterOptions);
        return {
          ...painter,
          loadCue: (template) => {
            dests.push(template.dest);
            return painter.loadCue(template);
          },
        };
      },
      createSurface: (size) => createNapiSurface(size),
      skipSpeakerOverOwnFootage: false,
      ...(options.faceTracks === undefined ? {} : { faceTracks: options.faceTracks }),
    },
    stylesDir,
  );
  const frames = new Map<number, Uint8Array>();
  const base = recordingSink();
  const sink = {
    ...base,
    write: async (frame: Uint8Array) => {
      if (options.keep?.includes(base.hashes.length) === true) {
        frames.set(base.hashes.length, frame.slice());
      }
      return base.write(frame);
    },
  };
  const result = await job(harness)({
    plan: { ...plan, canvases: [canvas] },
    analysis: fixtureAnalysis,
    canvas,
    faceTrackPath: '/work/a1/face-track.json',
    source: syntheticSource({
      frameCount: options.frameCount ?? 1,
      mask: options.mask ?? false,
      size: canvasSize(canvas),
    }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  // The hook is the last cue loaded (slots in schema order: featured, then hook).
  return { frames, hashes: base.hashes, hookDest: dests.at(-1), report: result.value };
}

function pixelOf(frame: Uint8Array, size: Size, at: { x: number; y: number }): number[] {
  const index = (Math.round(at.y) * size.width + Math.round(at.x)) * 4;
  return [frame[index] ?? -1, frame[index + 1] ?? -1, frame[index + 2] ?? -1];
}

function near(rgb: readonly number[], want: readonly number[], tolerance = 3): boolean {
  return want.every((value, i) => Math.abs((rgb[i] ?? -999) - value) <= tolerance);
}

/**
 * Bounding box of the pixels close to `want` in rows above `belowY` (default: the whole
 * frame); undefined when there are none. The synthetic footage is a red–green gradient with no
 * blue on frame 0, so it is never white or #111111, but it does pass lime near the bottom.
 */
function boundsOf(
  frame: Uint8Array,
  size: Size,
  want: { rgb: readonly number[]; belowY?: number },
): Rect | undefined {
  let box: { x0: number; y0: number; x1: number; y1: number } | undefined;
  for (let y = 0; y < (want.belowY ?? size.height); y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      if (!near(pixelOf(frame, size, { x, y }), want.rgb, 2)) continue;
      box = box ?? { x0: x, y0: y, x1: x, y1: y };
      box = {
        x0: Math.min(box.x0, x),
        y0: Math.min(box.y0, y),
        x1: Math.max(box.x1, x),
        y1: Math.max(box.y1, y),
      };
    }
  }
  return box && { x: box.x0, y: box.y0, width: box.x1 - box.x0 + 1, height: box.y1 - box.y0 + 1 };
}

const NINE_SIXTEEN = canvasSize('9:16');

const codes = (issues: readonly Pick<PlanIssue, 'code'>[]) => issues.map((issue) => issue.code);

/** A copy of the presets fixture with the pills preset's positions replaced. */
async function withPositions(positions: Record<string, number>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-hook-'));
  made.push(dir);
  await cp(join(STYLES_DIR, 'presets-fixture'), join(dir, 'presets-fixture'), { recursive: true });
  const path = join(dir, 'presets-fixture', 'hooks.json');
  const json = JSON.parse(await readFile(path, 'utf8')) as {
    presets: { pills: Record<string, unknown> };
  };
  json.presets.pills.positions = positions;
  await writeFile(path, JSON.stringify(json));
  return dir;
}

/** Saves a PNG still when HOOK_STILLS_DIR is set (for the merge report). */
function still(frame: Uint8Array | undefined, name: string, size: Size = NINE_SIXTEEN): void {
  const dir = process.env.HOOK_STILLS_DIR;
  if (dir === undefined || frame === undefined) return;
  mkdirSync(dir, { recursive: true });
  const image = createCanvas(size.width, size.height);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  image.getContext('2d').putImageData(new ImageData(clamped, size.width, size.height), 0, 0);
  writeFileSync(join(dir, name), image.toBuffer('image/png'));
}

describe('hook card wiring on the real engine', { timeout: 120_000 }, () => {
  it('draws the hook in front of the speaker cut-out (edge case 25)', async () => {
    const plan = hookPlan({ text: 'WAIT', palette: 'lime', position: 'middle' });
    const { frames } = await render(plan, { mask: true, keep: [0] });
    const frame = frames.get(0) as Uint8Array;
    // The mask is an opaque ellipse around (540, 998) reaching y ≈ 500: the plate's top half
    // (block centre 860, plate 798–922) is inside it, so a back cue would be covered there.
    expect(near(pixelOf(frame, NINE_SIXTEEN, { x: 540, y: 806 }), LIME)).toBe(true);
    still(frame, 'hook-front-of-speaker.png');
  });

  it('centres 1 and 3 lines on the chosen position (edge case 21)', async () => {
    const one = await render(hookPlan({ text: 'WAIT', palette: 'lime', position: 'middle' }), {
      keep: [0],
    });
    const three = await render(hookPlan({ text: LONG, palette: 'lime', position: 'middle' }), {
      keep: [0],
    });
    // Design and frame pixels match on 9:16: shift = 860 − 959 (+ 2 unused lines × 132 / 2).
    expect(one.hookDest?.y).toBe(860 - 959 + 132);
    expect(three.hookDest?.y).toBe(860 - 959);
    const oneBox = boundsOf(one.frames.get(0) as Uint8Array, NINE_SIXTEEN, LIME_ABOVE);
    const threeBox = boundsOf(three.frames.get(0) as Uint8Array, NINE_SIXTEEN, LIME_ABOVE);
    const centre = (box: Rect | undefined) => (box === undefined ? NaN : box.y + box.height / 2);
    expect(Math.abs(centre(oneBox) - 860)).toBeLessThanOrEqual(2);
    expect(Math.abs(centre(threeBox) - 860)).toBeLessThanOrEqual(2);
    still(one.frames.get(0), 'hook-1-line.png');
    still(three.frames.get(0), 'hook-3-lines.png');
  });

  it('auto avoids the face, and warns without a face track (edge case 22)', async () => {
    const plan = hookPlan({ text: 'WAIT', palette: 'lime' });
    const blind = await render(plan);
    expect(blind.hookDest?.y).toBe(520 - 959 + 132);
    expect(codes(blind.report.issues)).toContain('CUE_PLACEMENT_NO_FACE');
    // A head at rows 402–730 (face box plus head room) covers "upper" (454–586): "middle" is next.
    const seen = await render(plan, { faceTracks: faceAt(0.26) });
    expect(seen.hookDest?.y).toBe(860 - 959 + 132);
    const hookIssues = seen.report.issues.filter((issue) =>
      issue.path.startsWith('style.slots.hook'),
    );
    expect(hookIssues).toEqual([]);
  });

  it('keeps the hook above the captions only when they show (edge case 23)', async () => {
    const stylesDir = await withPositions({ low: 1400, upper: 520 });
    const hidden = await render(hookPlan({ text: 'WAIT', palette: 'lime', captions: 'hide' }), {
      stylesDir,
    });
    const shown = await render(hookPlan({ text: 'WAIT', palette: 'lime', captions: 'show' }), {
      stylesDir,
    });
    expect(hidden.hookDest?.y).toBe(1400 - 959 + 132);
    expect(shown.hookDest?.y).toBe(520 - 959 + 132);
  });

  it('hides captions while the hook shows and brings them back after (edge case 24)', async () => {
    // Hook until word 4 ("about", ends 1800 ms) + its 300 ms exit: on screen 0–2100 ms.
    const hook = { text: 'WAIT', palette: 'lime', untilWord: 4 };
    const keep = [30, 70];
    const options = { frameCount: 71, keep };
    const withCaptions = await render(hookPlan(hook), options);
    const plan = hookPlan(hook);
    const noCaptions = await render(
      { ...plan, captions: { ...plan.captions, enabled: false } },
      options,
    );
    // During the hook the frames match a render without captions; after it they differ.
    expect(withCaptions.hashes.slice(0, 63)).toEqual(noCaptions.hashes.slice(0, 63));
    expect(withCaptions.hashes[70]).not.toBe(noCaptions.hashes[70]);
    const events = withCaptions.report.captionEvents;
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.startMs >= 2100)).toBe(true);
    const cue = withCaptions.report.cueEvents.find((event) => event.slot === 'hook');
    expect(cue).toMatchObject({ id: 'hook', startMs: 0, endMs: 2100 });
    still(withCaptions.frames.get(30), 'hook-captions-hidden.png');
    still(withCaptions.frames.get(70), 'hook-after-captions-back.png');
    const shown = await render(hookPlan({ ...hook, captions: 'show' }), { frameCount: 31 });
    expect(shown.hashes[30]).not.toBe(noCaptions.hashes[30]);
  });

  it('stays inside the safe box on every canvas (edge case 27)', async () => {
    const plan = hookPlan({ text: LONG, position: 'top' });
    for (const canvas of ['9:16', '16:9', '1:1', '4:5', '4:3'] as const) {
      const size = canvasSize(canvas);
      const { frames } = await render(plan, { canvas, keep: [0] });
      const frame = frames.get(0) as Uint8Array;
      still(frame, `hook-${canvas.replace(':', 'x')}.png`, size);
      const box = safeBox(size);
      // The block (white plates, which the placement moves) stays inside vertically...
      const plates = boundsOf(frame, size, { rgb: [255, 255, 255] });
      expect(plates, canvas).toBeDefined();
      expect(plates?.y ?? -1, canvas).toBeGreaterThanOrEqual(box.y);
      expect((plates?.y ?? 0) + (plates?.height ?? Infinity), canvas).toBeLessThanOrEqual(
        box.y + box.height,
      );
      // ...and the text (#111111) inside it on both axes. The stand-in plates' designed padding
      // (720 px around a 288 px placeholder) is wider than a real preset's, so a long line's
      // plate may reach past the sides; their sizing is lottie-box.ts's rule, not placement.
      const text = boundsOf(frame, size, { rgb: [17, 17, 17] });
      expect(text, canvas).toBeDefined();
      if (text === undefined) continue;
      expect(text.x, canvas).toBeGreaterThanOrEqual(box.x);
      expect(text.x + text.width, canvas).toBeLessThanOrEqual(box.x + box.width);
      expect(text.y, canvas).toBeGreaterThanOrEqual(box.y);
      expect(text.y + text.height, canvas).toBeLessThanOrEqual(box.y + box.height);
    }
  });

  it('draws the same pixels for the same plan twice (edge case 28)', async () => {
    const plan = hookPlan({ text: LONG, palette: 'lime' });
    const first = await render(plan, { frameCount: 12, mask: true });
    const second = await render(plan, { frameCount: 12, mask: true });
    expect(first.hashes).toEqual(second.hashes);
  });

  it('does not move the hook for cuts in its first seconds (edge case 17)', async () => {
    const hook = { text: 'WAIT', palette: 'lime' };
    const cut = {
      id: 'cut-this',
      range: { startMs: 1250, endMs: 1550 },
      reason: 'filler' as const,
    };
    const uncut = await render(hookPlan(hook, { cuts: [] }));
    const cutPlan = hookPlan(hook, { cuts: [cut] });
    const cutOne = await render(cutPlan, { frameCount: 43, keep: [18, 42] });
    expect(cutOne.hookDest).toEqual(uncut.hookDest);
    // Output 600 ms is before the cut, 1400 ms after it (source 1700): the card is unchanged.
    const before = cutOne.frames.get(18) as Uint8Array;
    const after = cutOne.frames.get(42) as Uint8Array;
    const card = boundsOf(before, NINE_SIXTEEN, LIME_ABOVE);
    expect(card).toBeDefined();
    expect(boundsOf(after, NINE_SIXTEEN, LIME_ABOVE)).toEqual(card);
  });
});
