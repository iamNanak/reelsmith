import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraftMedia, mediaSourceClass } from './draft-media.js';

class FakeSourceBuffer extends EventTarget {
  updating = false;
  mode: AppendMode = 'sequence';
  timestampOffset = 0;
  appendWindowStart = 0;
  readonly appended: number[] = [];
  readonly buffered = { length: 0, start: () => 0, end: () => 0 } as unknown as TimeRanges;
  constructor(readonly mime: string) {
    super();
  }
  appendBuffer(data: ArrayBuffer): void {
    this.appended.push(data.byteLength);
    this.updating = true;
    queueMicrotask(() => {
      this.updating = false;
      this.dispatchEvent(new Event('updateend'));
    });
  }
  remove(): void {
    throw new Error('not expected');
  }
}

class FakeMediaSource extends EventTarget {
  static supported = true;
  static last: FakeMediaSource | undefined;
  readyState = 'closed';
  duration = Number.NaN;
  readonly buffers: FakeSourceBuffer[] = [];
  constructor() {
    super();
    FakeMediaSource.last = this;
  }
  static isTypeSupported(): boolean {
    return FakeMediaSource.supported;
  }
  addSourceBuffer(mime: string): FakeSourceBuffer {
    const buffer = new FakeSourceBuffer(mime);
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

  it('audio bufferedchange appends the master again when the playhead lost it', async () => {
    const media = createDraftMedia(REQ);
    source().open();
    const opened = await media?.opened;
    await opened?.feed.appendAudio({ bytes: new ArrayBuffer(7) });
    const audio = source().buffers[0];
    audio?.dispatchEvent(new Event('bufferedchange')); // buffered is empty: 12 s not covered
    await vi.waitFor(() => {
      expect(audio?.appended).toEqual([7, 7]);
    });
  });

  it('setDurationSec sets the MediaSource duration', async () => {
    const media = createDraftMedia(REQ);
    source().open();
    const opened = await media?.opened;
    await opened?.setDurationSec(24);
    expect(source().duration).toBe(24);
  });
});
