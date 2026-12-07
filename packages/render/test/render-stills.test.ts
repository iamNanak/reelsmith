import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { canvasSize, CanvasSchema, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import {
  onCanvas,
  punchInPlan,
  standInVisualFrames,
  visualPlan,
} from './fixtures/phase2-scenes.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

/**
 * Review stills, not a check: set RENDER_STILLS_DIR=<folder> to save frame 20 (cue held, a
 * caption lit, the visual faded in) of each scene as a PNG. Skipped otherwise. masked-9x16 is
 * the Phase 1 frame (the cue behind the synthetic speaker) to compare punch-in-9x16 with.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const renderer = createRenderer({ stylesDir: STYLES_DIR, visualFrames: standInVisualFrames });

function save(frame: Uint8Array, canvas: Canvas, name: string): void {
  const { width, height } = canvasSize(canvas);
  const image = createCanvas(width, height);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  image.getContext('2d').putImageData(new ImageData(clamped, width, height), 0, 0);
  writeFileSync(join(OUT ?? '.', name), image.toBuffer('image/png'));
}

async function still(scene: { plan: EditPlan; mask?: boolean }, canvas: Canvas, name: string) {
  const sink = recordingSink();
  const size = canvasSize(canvas);
  const result = await renderer.render({
    plan: onCanvas(canvas, scene.plan),
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: 21, size, mask: scene.mask ?? true }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  if (sink.last.frame !== undefined) save(sink.last.frame, canvas, name);
}

const slug = (canvas: Canvas) => canvas.replace(':', 'x');

describe.skipIf(OUT === undefined)('review stills', { timeout: 120_000 }, () => {
  it.each(CanvasSchema.options)('saves the %s still', async (canvas) => {
    // Without the synthetic person mask, so the cue's placement on the canvas is visible.
    await still({ plan: fixturePlan, mask: false }, canvas, `after-${slug(canvas)}.png`);
  });

  it('saves a punch-in still', async () => {
    await still({ plan: fixturePlan }, '9:16', 'masked-9x16.png');
    await still({ plan: punchInPlan }, '9:16', 'punch-in-9x16.png');
  });

  it('saves data-visual stills', async () => {
    await still({ plan: visualPlan }, '9:16', 'visual-9x16.png');
    await still({ plan: visualPlan }, '16:9', 'visual-16x9.png');
  });
});
