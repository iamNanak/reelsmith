import { createHash } from 'node:crypto';
import { canvasSize, CanvasSchema, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import {
  onCanvas,
  punchInPlan,
  standInVisualFrames,
  visualPlan,
} from './fixtures/phase2-scenes.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

/** The real hybrid engine on every canvas, with the camera and visual passes. */
const renderer = createRenderer({ stylesDir: STYLES_DIR, visualFrames: standInVisualFrames });

async function run(plan: EditPlan, canvas: Canvas, frameCount = 3) {
  const sink = recordingSink();
  const result = await renderer.render({
    plan: onCanvas(canvas, plan),
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount, size: canvasSize(canvas) }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  const digest = createHash('sha256').update(sink.hashes.join('')).digest('hex');
  return { sink, report: result.value, digest };
}

describe('real engine on every canvas', { timeout: 120_000 }, () => {
  it.each(CanvasSchema.options)('renders %s the same way twice', async (canvas) => {
    const first = await run(fixturePlan, canvas);
    const second = await run(fixturePlan, canvas);
    expect(first.sink.last.frame?.length).toBe(
      canvasSize(canvas).width * canvasSize(canvas).height * 4,
    );
    expect(second.digest).toBe(first.digest);
  });

  it('punches in deterministically, and the frames really change', async () => {
    const still = await run(fixturePlan, '9:16');
    const first = await run(punchInPlan, '9:16');
    const second = await run(punchInPlan, '9:16');
    expect(second.digest).toBe(first.digest);
    expect(first.sink.hashes[0]).not.toBe(still.sink.hashes[0]);
    expect(first.report.issues.map((issue) => issue.code)).toEqual(['FACE_TRACK_MISSING']);
  });

  it('paints data visuals deterministically', async () => {
    const plain = await run(fixturePlan, '16:9', 16);
    const first = await run(visualPlan, '16:9', 16);
    const second = await run(visualPlan, '16:9', 16);
    expect(second.digest).toBe(first.digest);
    expect(first.digest).not.toBe(plain.digest);
    expect(first.report.issues).toEqual([]);
  });
});
