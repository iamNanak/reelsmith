/**
 * The Studio places each draft window at the reply's startMs and checks it against firstFrame,
 * frameCount and fps. Those meanings were never written down, and the Studio was tested only
 * against its own fake replies (QA C1). The shared fixture holds real replies; this test keeps
 * the engine answering exactly them, and the Studio's tests play the same file.
 */
import { readFileSync } from 'node:fs';
import type { FrameRate } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { draftFrames } from '../../src/domain/draft-window.js';

interface ContractCase {
  readonly name: string;
  readonly reel: { readonly rate: FrameRate; readonly frameCount: number };
  readonly windows: readonly {
    readonly ask: { readonly startMs: number; readonly endMs: number; readonly stride: 'auto' };
    readonly reply: {
      readonly firstFrame: number;
      readonly frameCount: number;
      readonly fps: number;
      readonly fpsExact: FrameRate;
      readonly startMs: number;
      readonly endMs: number;
    };
  }[];
}

const FIXTURE = new URL('../../../../tests/contracts/render-draft-replies.json', import.meta.url);
const { cases } = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { cases: ContractCase[] };

describe('render_draft reply contract (shared with the Studio)', () => {
  it.each(cases)('$name', ({ reel, windows }) => {
    for (const { ask, reply } of windows) {
      const drawn = draftFrames({ ...reel, ...ask });
      if (!drawn.ok) throw new Error(drawn.error.message);
      const { indices, fps, startMs, endMs } = drawn.value;
      expect({
        firstFrame: indices[0],
        frameCount: indices.length,
        fpsExact: fps,
        startMs,
        endMs,
      }).toEqual({
        firstFrame: reply.firstFrame,
        frameCount: reply.frameCount,
        fpsExact: reply.fpsExact,
        startMs: reply.startMs,
        endMs: reply.endMs,
      });
      // The tool sends fps as one number: num / den, unrounded.
      expect(fps.num / fps.den).toBe(reply.fps);
      // startMs is the time of the full-rate frame firstFrame (never firstFrame / draft fps).
      expect(startMs).toBeCloseTo((reply.firstFrame * 1000 * reel.rate.den) / reel.rate.num, 9);
    }
  });
});
