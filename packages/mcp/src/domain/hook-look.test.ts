import type { RenderReport } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { hookLookTimes, hookRenderLook } from './hook-look.js';

function report(cueEvents: RenderReport['cueEvents'], durationMs = 20_000): RenderReport {
  return { cueEvents, durationMs } as unknown as RenderReport;
}

describe('hook look guidance', () => {
  it('asks for 0, 400, the middle and 200 ms after the end', () => {
    expect(hookLookTimes({ startMs: 0, endMs: 3000 }, 20_000)).toEqual([0, 400, 1500, 3200]);
  });

  it('keeps every time inside a short reel, each once', () => {
    expect(hookLookTimes({ startMs: 0, endMs: 600 }, 700)).toEqual([0, 300, 400, 699]);
    expect(hookLookTimes({ startMs: 0, endMs: 300 }, 300)).toEqual([0, 150, 299]);
  });

  it('gives the render reply a line only when the reel drew a hook card', () => {
    expect(hookRenderLook(undefined)).toEqual([]);
    const featured = { slot: 'featured', id: 'f-1', startMs: 900, endMs: 1500 };
    expect(hookRenderLook(report([featured]))).toEqual([]);
    const hook = { slot: 'hook', id: 'hook', startMs: 0, endMs: 2600 };
    const [line] = hookRenderLook(report([featured, hook]));
    expect(line).toContain(
      'hook card (0–2600 ms): call look with this jobId and atMs [0, 400, 1300, 2800]',
    );
    expect(line).toContain('not over the face');
  });
});
