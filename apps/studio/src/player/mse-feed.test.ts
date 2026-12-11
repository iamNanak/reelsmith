import { describe, expect, it } from 'vitest';
import { audioPrimingSec, createMseFeed, windowStartSec, type BufferLike } from './mse-feed.js';

interface Call {
  readonly op: 'append' | 'remove';
  readonly offset: number;
  readonly whileUpdating: boolean;
  readonly range?: readonly [number, number];
  readonly size?: number;
  readonly windowEnd?: number;
}

/** A SourceBuffer stand-in: one async update at a time, `updateend` on a microtask. */
class FakeBuffer extends EventTarget implements BufferLike {
  updating = false;
  mode: AppendMode = 'sequence';
  timestampOffset = 0;
  private start = 0;
  private end = Number.POSITIVE_INFINITY;
  readonly calls: Call[] = [];
  quotaOnce = false;
  /** What `buffered` reports; tests set it. */
  ranges: [number, number][] = [];

  // Like a real SourceBuffer: start must stay below end, and neither changes mid-update.
  get appendWindowStart(): number {
    return this.start;
  }
  set appendWindowStart(value: number) {
    if (this.updating || value >= this.end) throw new DOMException('', 'InvalidStateError');
    this.start = value;
  }
  get appendWindowEnd(): number {
    return this.end;
  }
  set appendWindowEnd(value: number) {
    if (this.updating || value <= this.start) throw new DOMException('', 'InvalidStateError');
    this.end = value;
  }

  get buffered(): TimeRanges {
    const ranges = this.ranges;
    return {
      length: ranges.length,
      start: (i: number) => ranges[i]?.[0] ?? 0,
      end: (i: number) => ranges[i]?.[1] ?? 0,
    };
  }

  appendBuffer(data: ArrayBuffer): void {
    this.calls.push({
      op: 'append',
      offset: this.timestampOffset,
      whileUpdating: this.updating,
      size: data.byteLength,
      windowEnd: this.end,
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
const CLOCK = { playheadSec: () => 0, durationSec: () => 0 };
/** A 60 s reel. */
const REEL = { playheadSec: () => 0, durationSec: () => 60 };

describe('createMseFeed', () => {
  it('appends one at a time in call order', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
    const first = feed.appendWindow({ startSec: 0, bytes: bytes(1) });
    const second = feed.appendWindow({ startSec: 6, bytes: bytes(2) });
    await Promise.all([first, second]);
    expect(b.video.calls.map((c) => c.size)).toEqual([1, 2]);
    expect(b.video.calls.some((c) => c.whileUpdating)).toBe(false);
  });

  it('sets timestampOffset to the window start', async () => {
    const b = buffers();
    await createMseFeed(b, CLOCK).appendWindow({ startSec: 12, bytes: bytes(1) });
    expect(b.video.calls[0]?.offset).toBe(12);
  });

  it('video buffer is in segments mode', () => {
    const b = buffers();
    createMseFeed(b, CLOCK);
    expect(b.video.mode).toBe('segments');
  });

  it('audio appends run in their own queue, in order', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
    await Promise.all([
      feed.appendAudio({ bytes: bytes(3) }),
      feed.appendAudio({ bytes: bytes(4) }),
    ]);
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
    await createMseFeed(b, CLOCK).evictAround(100, 200);
    const removes = b.video.calls.map((c) => c.range);
    expect(removes).toEqual([
      [0, 70],
      [160, 200],
    ]);
  });

  it('evictAround never asks for an empty range', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
    await feed.evictAround(10, 40); // nothing behind (10 − 30 < 0), nothing ahead (70 > 40)
    await feed.evictAround(31, 91); // behind is 1 s; ahead ends exactly at the duration
    const ranges = b.video.calls.map((c) => c.range);
    expect(ranges).toEqual([[0, 1]]);
  });

  it('removeRange skips an empty range and removes a real one', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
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

describe('audio master', () => {
  it('trims AAC priming: offset −priming, nothing kept before 0', async () => {
    const b = buffers();
    await createMseFeed(b, CLOCK).appendAudio({ bytes: bytes(8), primingSec: 2112 / 48_000 });
    expect(b.audio.timestampOffset).toBeCloseTo(-0.044, 9);
    expect(b.audio.appendWindowStart).toBe(0);
    expect(b.audio.calls[0]?.offset).toBeCloseTo(-0.044, 9);
  });

  it('no priming leaves the offset at 0', async () => {
    const b = buffers();
    b.audio.timestampOffset = 5;
    await createMseFeed(b, CLOCK).appendAudio({ bytes: bytes(8) });
    expect(b.audio.timestampOffset).toBe(0);
  });

  it('reads audioPrimingSec from the reply, 0 when absent', () => {
    expect(audioPrimingSec({ audioPrimingSec: 0.021333 })).toBe(0.021333);
    expect(audioPrimingSec({})).toBe(0);
    expect(audioPrimingSec({ audioPrimingSec: Number.NaN })).toBe(0);
  });

  it('appends the kept master again when the browser dropped audio at the playhead', async () => {
    const b = buffers();
    const feed = createMseFeed(b, REEL);
    b.audio.ranges = [[0, 40]];
    await feed.appendAudio({ bytes: bytes(9), primingSec: 0.02 });
    expect(feed.audioCovers(12)).toBe(true);
    expect(await feed.ensureAudio(12)).toBe(false);
    b.audio.ranges = [[30, 40]]; // evicted 0…30
    expect(feed.audioCovers(12)).toBe(false);
    expect(await feed.ensureAudio(12)).toBe(true);
    expect(b.audio.calls.map((c) => [c.size, c.offset])).toEqual([
      [9, -0.02],
      [9, -0.02],
    ]);
  });

  it('after clearAudio there is nothing to append again', async () => {
    const b = buffers();
    const feed = createMseFeed(b, REEL);
    b.audio.ranges = [[0, 40]];
    await feed.appendAudio({ bytes: bytes(9) });
    await feed.clearAudio();
    b.audio.ranges = [];
    expect(await feed.ensureAudio(1)).toBe(false);
  });
});

describe('audio after the reel gets shorter', () => {
  async function shrunk() {
    const b = buffers();
    const feed = createMseFeed(b, REEL);
    b.audio.ranges = [[0, 60]];
    await feed.appendAudio({ bytes: bytes(9) });
    await feed.setDuration(42, () => undefined);
    b.audio.ranges = [[0, 42]]; // what the browser keeps after the remove
    return { b, feed };
  }

  it('the first master is cut at the reel duration', async () => {
    const { b } = await shrunk();
    expect(b.audio.calls[0]?.windowEnd).toBe(60);
  });

  it('a playhead at the new end does not re-append the old master', async () => {
    const { b, feed } = await shrunk();
    expect(await feed.ensureAudio(42)).toBe(false);
    expect(await feed.ensureAudio(50)).toBe(false);
    expect(b.audio.calls.filter((c) => c.op === 'append')).toHaveLength(1);
  });

  it('a refill mid-reel appends only up to the current duration', async () => {
    const { b, feed } = await shrunk();
    b.audio.ranges = [[30, 42]]; // the browser dropped 0…30
    expect(await feed.ensureAudio(12)).toBe(true);
    const appends = b.audio.calls.filter((c) => c.op === 'append');
    expect(appends.map((c) => c.windowEnd)).toEqual([60, 42]);
    expect(b.audio.appendWindowStart).toBe(0);
  });

  it('no refill past the end of the master itself', async () => {
    const b = buffers();
    const feed = createMseFeed(b, { playheadSec: () => 0, durationSec: () => 90 });
    b.audio.ranges = [[0, 60]];
    await feed.appendAudio({ bytes: bytes(9) });
    expect(await feed.ensureAudio(70)).toBe(false);
  });

  it('audio is in segments mode', () => {
    const b = buffers();
    createMseFeed(b, REEL);
    expect(b.audio.mode).toBe('segments');
  });
});

describe('setDuration', () => {
  it('removes buffered media past a shorter duration, then applies it', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
    b.video.ranges = [[0, 60]];
    b.audio.ranges = [[0, 60.02]];
    const applied: { sec: number; videoBusy: boolean; removes: number }[] = [];
    await feed.setDuration(42, (sec) =>
      applied.push({
        sec,
        videoBusy: b.video.updating || b.audio.updating,
        removes: b.video.calls.length + b.audio.calls.length,
      }),
    );
    expect(b.video.calls.map((c) => c.range)).toEqual([[42, 60]]);
    expect(b.audio.calls.map((c) => c.range)).toEqual([[42, 60.02]]);
    expect(applied).toEqual([{ sec: 42, videoBusy: false, removes: 2 }]);
  });

  it('a longer duration removes nothing (no empty ranges)', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
    b.video.ranges = [[0, 30]];
    const applied: number[] = [];
    await feed.setDuration(50, (sec) => applied.push(sec));
    expect([...b.video.calls, ...b.audio.calls]).toEqual([]);
    expect(applied).toEqual([50]);
  });

  it('waits for appends queued before it', async () => {
    const b = buffers();
    const feed = createMseFeed(b, CLOCK);
    const order: string[] = [];
    const appended = feed
      .appendWindow({ startSec: 0, bytes: bytes(1) })
      .then(() => order.push('window'));
    const audio = feed.appendAudio({ bytes: bytes(2) }).then(() => order.push('audio'));
    await feed.setDuration(10, () => order.push('duration'));
    await Promise.all([appended, audio]);
    expect(order.at(-1)).toBe('duration');
  });
});
