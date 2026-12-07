import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import type { DisplayListPainter } from '../src/ports/display-list-painter.port.js';
import type { LayerPainter } from '../src/ports/layer-painter.port.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job } from './render-harness.js';

/** The caption look comes from the style's captions.json, per render. */
const CAPTIONS_DIR = fileURLToPath(new URL('./fixtures/captions-style/', import.meta.url));
const captionsPlan = { ...fixturePlan, style: { ...fixturePlan.style, id: 'billboard-captions' } };

interface Spy {
  readonly painter: LayerPainter & DisplayListPainter;
  readonly paints: CaptionPaint[];
}

function spyPainter(): Spy {
  const inner = createFakePainter();
  const paints: CaptionPaint[] = [];
  const painter: LayerPainter & DisplayListPainter = {
    ...inner,
    paintCaption(paint) {
      paints.push(paint);
      return inner.paintCaption(paint);
    },
  };
  return { painter, paints };
}

async function render(plan: typeof fixturePlan, stylesDir?: string) {
  const spy = spyPainter();
  const harness = fakeHarness({ createPainter: () => Promise.resolve(spy.painter) }, stylesDir);
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: 21 }),
    sink: recordingSink(),
  });
  if (!result.ok) throw new Error(result.error.message);
  return spy.paints;
}

describe('render job: caption look per style', { timeout: 60_000 }, () => {
  it('uses the default look for a style without captions.json', async () => {
    const [first] = await render(fixturePlan);
    expect(first?.fontPx).toBe(88);
    expect(first?.runs.map((run) => run.color)).toContain('#FFD600');
  });

  it("uses the style's captions.json look", async () => {
    const [first] = await render(captionsPlan, CAPTIONS_DIR);
    expect(first?.runs.map((run) => run.color)).toContain('#C6FF00');
    expect(first?.runs.map((run) => run.color)).not.toContain('#FFD600');
    // Up to 96 px (it may shrink to fit), lines 1.15 × the size, the last ending at y 1400.
    const fontPx = first?.fontPx ?? 0;
    expect(fontPx).toBeLessThanOrEqual(96);
    expect(fontPx).toBeGreaterThan(88);
    const ys = [...new Set(first?.runs.map((run) => run.y))];
    expect(ys.at(-1)).toBe(1400 - Math.round(fontPx * 1.15));
  });
});
