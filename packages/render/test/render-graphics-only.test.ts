import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeSurface, type FakeSurface } from './fakes/fake-surface.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job } from './render-harness.js';

const HEAVY = { timeout: 60_000 };
const size = canvasSize('9:16');

describe('graphicsOnly render (project overlay)', HEAVY, () => {
  it('draws on the graphics surface, not the footage one', async () => {
    const graphics: FakeSurface[] = [];
    const harness = fakeHarness({
      createGraphicsSurface: (s) => {
        const surface = createFakeSurface(s);
        graphics.push(surface);
        return surface;
      },
    });
    const sink = recordingSink();
    const result = await job(harness)({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 2, size }),
      sink,
      graphicsOnly: true,
    });
    expect(result.ok).toBe(true);
    expect(graphics).toHaveLength(1);
    expect(harness.surfaces).toHaveLength(0);
    expect(sink.hashes).toHaveLength(2);
  });

  it('fails GRAPHICS_ONLY_UNAVAILABLE and aborts the sink without a graphics surface', async () => {
    const sink = recordingSink();
    const result = await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 1, size }),
      sink,
      graphicsOnly: true,
    });
    expect(result.ok ? '' : result.error.code).toBe('GRAPHICS_ONLY_UNAVAILABLE');
    expect(sink.state.aborted).toBe(true);
  });
});
