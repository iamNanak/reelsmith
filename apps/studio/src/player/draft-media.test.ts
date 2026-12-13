import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraftMedia, mediaSourceClass } from './draft-media.js';

/** Like the MSE spec: an append, a remove or a new timestampOffset reopens an ended source. */
class FakeSourceBuffer extends EventTarget {
  updating = false;
  mode: AppendMode = 'sequence';
  private offset = 0;
  appendWindowStart = 0;
  appendWindowEnd = Number.POSITIVE_INFINITY;
  readonly appended: number[] = [];
  readonly removed: [number, number][] = [];
  ranges: [number, number][] = [];
  constructor(
    readonly mime: string,
    private readonly parent: FakeMediaSource,
  ) {
    super();
  }
  get timestampOffset(): number {
    return this.offset;
  }
  set timestampOffset(value: number) {
    this.parent.reopenIfEnded();
    this.offset = value;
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
    this.parent.reopenIfEnded();
    this.appended.push(data.byteLength);
    this.finish();
  }
  remove(start: number, end: number): void {
    this.parent.reopenIfEnded();
    this.removed.push([start, end]);
    this.ranges = this.ranges.map(([a, b]) => [a, Math.min(b, start)]);
    this.finish();
  }
  private finish(): void {
    this.updating = true;
    queueMicrotask(() => {
      this.updating = false;
      this.dispatchEvent(new Event('updateend'));
    });
  }
}

/** Like the MSE spec: duration and endOfStream() throw unless open; endOfStream needs idle buffers. */
class FakeMediaSource extends EventTarget {
  static supported = true;
  static last: FakeMediaSource | undefined;
  readyState = 'closed';
  private length = Number.NaN;
  readonly buffers: FakeSourceBuffer[] = [];
  ends = 0;
  get duration(): number {
    return this.length;
  }
  set duration(value: number) {
    if (this.readyState !== 'open') throw new DOMException('not open', 'InvalidStateError');
    this.length = value;
  }
  endOfStream(): void {
    if (this.readyState !== 'open' || this.buffers.some((b) => b.updating))
      throw new DOMException('not open or busy', 'InvalidStateError');
    this.readyState = 'ended';
    this.ends += 1;
  }
  reopenIfEnded(): void {
    if (this.readyState === 'ended') this.open();
  }
  constructor() {
    super();
    FakeMediaSource.last = this;
  }
  static isTypeSupported(): boolean {
    return FakeMediaSource.supported;
  }
  addSourceBuffer(mime: string): FakeSourceBuffer {
    const buffer = new FakeSourceBuffer(mime, this);
    this.buffers.push(buffer);
    return buffer;
  }
  open(): void {
    this.readyState = 'open';
    this.dispatchEvent(new Event('sourceopen'));
  }
}

const REQ = {
  videoMime: 'video/mp4; codecs="avc1.64001f"',
  audioMime: 'audio/mp4; codecs="mp4a.40.2"',
  durationSec: 30,
  clock: { playheadSec: () => 12, durationSec: () => 30 },
};

const revoke = vi.fn<(url: string) => void>();

beforeEach(() => {
  FakeMediaSource.supported = true;
  vi.stubGlobal('MediaSource', FakeMediaSource);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:draft');
  revoke.mockClear();
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function source(): FakeMediaSource {
  const last = FakeMediaSource.last;
  if (last === undefined) throw new Error('no MediaSource made');
  return last;
}

describe('createDraftMedia', () => {
  it('prefers ManagedMediaSource', () => {
    class Managed extends FakeMediaSource {}
    vi.stubGlobal('ManagedMediaSource', Managed);
    expect(mediaSourceClass()).toBe(Managed);
  });

  it('is undefined with no MSE or an unsupported type', () => {
    FakeMediaSource.supported = false;
    expect(createDraftMedia(REQ)).toBeUndefined();
    vi.stubGlobal('MediaSource', undefined);
    expect(createDraftMedia(REQ)).toBeUndefined();
  });

  it('opens audio then video buffers and sets the duration', async () => {
    const media = createDraftMedia(REQ);
    expect(media?.url).toBe('blob:draft');
    source().open();
    await media?.opened;
    expect(source().buffers.map((b) => b.mime)).toEqual([REQ.audioMime, REQ.videoMime]);
    expect(source().duration).toBe(30);
  });

  it('close() rejects an opened that never came', async () => {
    const media = createDraftMedia(REQ);
    media?.close();
    await expect(media?.opened).rejects.toThrow('closed');
    expect(revoke).toHaveBeenCalledWith('blob:draft');
  });

  it('sourceclose rejects an opened that never came', async () => {
    const media = createDraftMedia(REQ);
    source().dispatchEvent(new Event('sourceclose'));
    await expect(media?.opened).rejects.toThrow('closed');
  });

  async function withMaster() {
    const media = createDraftMedia(REQ);
    source().open();
    const opened = await media?.opened;
    const audio = source().buffers[0];
    if (opened === undefined || audio === undefined) throw new Error('not opened');
    audio.ranges = [[0, 30]];
    await opened.feed.appendAudio({ bytes: new ArrayBuffer(7) });
    return { opened, audio };
  }

  it('audio bufferedchange appends the master again when the playhead lost it', async () => {
    const { audio } = await withMaster();
    audio.ranges = [[20, 30]]; // the browser dropped 0…20; the playhead is at 12
    audio.dispatchEvent(new Event('bufferedchange'));
    await vi.waitFor(() => {
      expect(audio.appended).toEqual([7, 7]);
    });
  });

  it('a shorter reel: the bufferedchange of its remove does not regrow the duration', async () => {
    const { opened, audio } = await withMaster();
    await opened.setDurationSec(10); // playhead 12 is now past the end
    audio.dispatchEvent(new Event('bufferedchange'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(audio.removed).toEqual([[10, 30]]);
    expect(audio.appended).toEqual([7]);
    expect(source().duration).toBe(10);
  });

  it('setDurationSec sets the MediaSource duration', async () => {
    const media = createDraftMedia(REQ);
    source().open();
    const opened = await media?.opened;
    await opened?.setDurationSec(24);
    expect(source().duration).toBe(24);
  });
});

describe('end of stream (QA NEW-2: the draft never reached "ended")', () => {
  async function opened() {
    const media = createDraftMedia(REQ);
    source().open();
    const draft = await media?.opened;
    if (draft === undefined) throw new Error('not opened');
    return draft;
  }

  it('endOfStream ends the open source once both buffers are idle', async () => {
    const draft = await opened();
    const append = draft.feed.appendWindow({ startSec: 24, bytes: new ArrayBuffer(3) });
    const end = draft.endOfStream();
    await Promise.all([append, end]);
    expect(source().readyState).toBe('ended');
    expect(source().ends).toBe(1);
  });

  it('a second endOfStream, or one on a closed source, does nothing', async () => {
    const draft = await opened();
    await draft.endOfStream();
    await draft.endOfStream();
    expect(source().ends).toBe(1);
  });

  it('a later window reopens the ended source (the spec does it on append)', async () => {
    const draft = await opened();
    await draft.endOfStream();
    await draft.feed.appendWindow({ startSec: 6, bytes: new ArrayBuffer(3) });
    expect(source().readyState).toBe('open');
  });

  it('a duration change on an ended source reopens it first, then sets the duration', async () => {
    const draft = await opened();
    await draft.endOfStream();
    await draft.setDurationSec(24);
    expect(source().readyState).toBe('open');
    expect(source().duration).toBe(24);
  });
});
