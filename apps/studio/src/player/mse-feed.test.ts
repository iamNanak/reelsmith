import { describe, expect, it } from 'vitest';
import { createMseFeed, windowStartSec, type BufferLike } from './mse-feed.js';

interface Call {
  readonly op: 'append' | 'remove';
  readonly offset: number;
  readonly whileUpdating: boolean;
  readonly range?: readonly [number, number];
  readonly size?: number;
}

/** A SourceBuffer stand-in: one async update at a time, `updateend` on a microtask. */
class FakeBuffer extends EventTarget implements BufferLike {
  updating = false;
  mode: AppendMode = 'sequence';
  timestampOffset = 0;
  readonly calls: Call[] = [];
  quotaOnce = false;
  readonly buffered = { length: 0, start: () => 0, end: () => 0 } as TimeRanges;

  appendBuffer(data: ArrayBuffer): void {
    this.calls.push({
      op: 'append',
      offset: this.timestampOffset,
      whileUpdating: this.updating,
      size: data.byteLength,
    });
    if (this.quotaOnce) {
      this.quotaOnce = false;
      throw new DOMException('', 'QuotaExceededError');
    }
    this.update();
  }

  remove(start: number, end: number): void {
    if (!(end > start)) throw new TypeError('remove: end must be greater than start');
    this.calls.push({
      op: 'remove',
      offset: this.timestampOffset,
      whileUpdating: this.updating,
      range: [start, end],
    });
    this.update();
  }

  private update(): void {
    this.updating = true;
    queueMicrotask(() => {
      this.updating = false;
      this.dispatchEvent(new Event('updateend'));
    });
  }
}

function buffers() {
  return { audio: new FakeBuffer(), video: new FakeBuffer() };
}

const bytes = (size: number) => new ArrayBuffer(size);

describe('createMseFeed', () => {
  it('appends one at a time in call order', async () => {
    const b = buffers();
    const feed = createMseFeed(b);
    const first = feed.appendWindow({ startSec: 0, bytes: bytes(1) });
    const second = feed.appendWindow({ startSec: 6, bytes: bytes(2) });
    await Promise.all([first, second]);
    expect(b.video.calls.map((c) => c.size)).toEqual([1, 2]);
    expect(b.video.calls.some((c) => c.whileUpdating)).toBe(false);
  });

  it('sets timestampOffset to the window start', async () => {
    const b = buffers();
    await createMseFeed(b).appendWindow({ startSec: 12, bytes: bytes(1) });
    expect(b.video.calls[0]?.offset).toBe(12);
  });

  it('video buffer is in segments mode', () => {
    const b = buffers();
    createMseFeed(b);
    expect(b.video.mode).toBe('segments');
  });

  it('audio appends run in their own queue, in order', async () => {
    const b = buffers();
    const feed = createMseFeed(b);
    await Promise.all([feed.appendAudio(bytes(3)), feed.appendAudio(bytes(4))]);
    expect(b.audio.calls.map((c) => c.size)).toEqual([3, 4]);
    expect(b.audio.calls.some((c) => c.whileUpdating)).toBe(false);
    expect(b.video.calls).toEqual([]);
  });

  it('quota: evicts around the playhead and retries once', async () => {
    const b = buffers();
    b.video.quotaOnce = true;
    const clock = { playheadSec: () => 50, durationSec: () => 300 };
    await createMseFeed(b, clock).appendWindow({ startSec: 54, bytes: bytes(5) });
    const removes = b.video.calls.filter((c) => c.op === 'remove').map((c) => c.range);
    expect(removes).toEqual([
      [0, 20],
      [110, 300],
    ]);
    const appends = b.video.calls.filter((c) => c.op === 'append');
    expect(appends.map((c) => c.size)).toEqual([5, 5]);
  });

  it('quota: a second failure rejects', async () => {
    const b = buffers();
    const feed = createMseFeed(b, { playheadSec: () => 0, durationSec: () => 10 });
    b.video.quotaOnce = true;
    b.video.appendBuffer = function (this: FakeBuffer) {
      throw new DOMException('', 'QuotaExceededError');
    };
    await expect(feed.appendWindow({ startSec: 0, bytes: bytes(1) })).rejects.toThrow();
  });

  it('evictAround removes outside −30 s … +60 s', async () => {
    const b = buffers();
    await createMseFeed(b).evictAround(100, 200);
    const removes = b.video.calls.map((c) => c.range);
    expect(removes).toEqual([
      [0, 70],
      [160, 200],
    ]);
  });

  it('evictAround never asks for an empty range', async () => {
    const b = buffers();
    const feed = createMseFeed(b);
    await feed.evictAround(10, 40); // nothing behind (10 − 30 < 0), nothing ahead (70 > 40)
    await feed.evictAround(31, 91); // behind is 1 s; ahead ends exactly at the duration
    const ranges = b.video.calls.map((c) => c.range);
    expect(ranges).toEqual([[0, 1]]);
  });

  it('removeRange skips an empty range and removes a real one', async () => {
    const b = buffers();
    const feed = createMseFeed(b);
    await feed.removeRange(5, 5);
    await feed.removeRange(6, 12);
    expect(b.video.calls.map((c) => c.range)).toEqual([[6, 12]]);
  });
});

describe('windowStartSec', () => {
  it('places a window at its first output frame, not its asked start', () => {
    // Stride rounding can start the window a frame after startMs: 181 / 30 s, not 6.000 s.
    expect(windowStartSec({ firstFrame: 181, fps: 30, startMs: 6000 })).toBeCloseTo(181 / 30, 9);
    expect(windowStartSec({ firstFrame: 300, fps: 30000 / 1001 })).toBeCloseTo(10.01, 9);
  });

  it('falls back to startMs when the reply has no frame position', () => {
    expect(windowStartSec({ startMs: 12_000 })).toBe(12);
    expect(windowStartSec({ firstFrame: 10, fps: 0, startMs: 500 })).toBe(0.5);
    expect(windowStartSec({})).toBe(0);
  });
});
