import { ok } from '@reelsmith/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FrameSink, FrameSource, RgbaFrame } from '../ports/frame.port.js';
import type { Surface } from '../ports/surface.port.js';
import type { FramePasses } from './frame-passes.js';
import { drawFrames, renderRange } from './render-range.js';
import type { TimelineRun } from './render-timeline.js';

const FRAMES = 10;
const frameOf = (index: number): RgbaFrame => ({
  width: 1,
  height: 1,
  data: Uint8Array.of(index, 0, 0, 255),
});

let requestedOnly: number[] | undefined;
let warmed: number[];
let drawn: number[];
let written: Uint8Array[];

/** A source over FRAMES frames whose data[0] is the index; `short` frames fewer are delivered. */
function source(short = 0): FrameSource {
  return {
    frameRate: { num: 30, den: 1 },
    frameCount: FRAMES,
    async *frames(only) {
      requestedOnly = only === undefined ? undefined : [...only];
      const list = only ?? Array.from({ length: FRAMES }, (_, i) => i);
      for (const index of list.slice(0, list.length - short)) {
        yield await Promise.resolve(frameOf(index));
      }
    },
  };
}

function runOf(short = 0): TimelineRun {
  let last: Uint8Array = new Uint8Array(4);
  const surface = { width: 1, height: 1, read: () => last.slice() } as unknown as Surface;
  const passes = {
    draw: (frame: RgbaFrame, index: number) => {
      drawn.push(index);
      last = frame.data;
    },
    warmIndices: () => [1],
    warm: (_frame: RgbaFrame, index: number) => {
      warmed.push(index);
      return Promise.resolve();
    },
  } as unknown as FramePasses;
  const sink = {
    write: (frame: Uint8Array) => {
      written.push(frame);
      return Promise.resolve();
    },
  } as unknown as FrameSink;
  return { source: source(short), sink, surface, passes, frameCount: FRAMES, now: () => 0 };
}

beforeEach(() => {
  requestedOnly = undefined;
  warmed = [];
  drawn = [];
  written = [];
});

describe('renderRange', () => {
  it('warms then draws only the asked frames, in order', async () => {
    const result = await renderRange({ ...runOf(), indices: [4, 6, 8] });
    expect(result).toEqual(ok(3));
    expect(requestedOnly).toEqual([1, 4, 6, 8]);
    expect(warmed).toEqual([1]);
    expect(drawn).toEqual([4, 6, 8]);
    expect(written.map((f) => f[0])).toEqual([4, 6, 8]);
  });

  it('a source one frame short repeats the last frame', async () => {
    const result = await renderRange({ ...runOf(1), indices: [4, 6, 8] });
    expect(result).toEqual(ok(3));
    expect(written.map((f) => f[0])).toEqual([4, 6, 6]);
  });

  it('a source two frames short is SOURCE_SHORT', async () => {
    const result = await renderRange({ ...runOf(2), indices: [4, 6, 8] });
    expect(!result.ok && result.error.code).toBe('SOURCE_SHORT');
  });

  it('stops with ABORTED when the signal is aborted', async () => {
    const abort = new AbortController();
    abort.abort();
    const result = await renderRange({ ...runOf(), indices: [4, 6], signal: abort.signal });
    expect(!result.ok && result.error.code).toBe('ABORTED');
    expect(written).toEqual([]);
  });

  it('reports progress over the asked frames only', async () => {
    const seen: (string | undefined)[] = [];
    const onProgress = (p: { note?: string }) => seen.push(p.note);
    await renderRange({ ...runOf(), indices: [4, 6, 8], onProgress });
    expect(seen.at(-1)).toBe('3/3 frames');
  });
});

describe('drawFrames', () => {
  it('drawFrames without frames is renderTimeline', async () => {
    const result = await drawFrames(runOf());
    expect(result).toEqual(ok(FRAMES));
    expect(requestedOnly).toBeUndefined();
    expect(warmed).toEqual([]);
    expect(written.map((f) => f[0])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('drawFrames with frames is renderRange', async () => {
    const result = await drawFrames(runOf(), { indices: [2, 3] });
    expect(result).toEqual(ok(2));
    expect(requestedOnly).toEqual([1, 2, 3]);
  });
});
