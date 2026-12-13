// QA NEW-2: draft playback never reached "ended". The last window's video ends a frame or two
// before the reel's duration, so without endOfStream() the player waits there forever.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftAsk, DraftReply } from '../api.js';
import { flush, reply, setup } from './draft-controller.fakes.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('QA NEW-2: the draft ends at the end of the reel', () => {
  it('ends the stream once the last window lands, after its append', async () => {
    const { media } = setup();
    await flush();
    expect(media.ends).toHaveLength(1);
    expect(media.log.slice(0, media.ends[0])).toEqual([
      'media 6.95',
      'audio 0.02',
      'window 0',
      'window 6.006',
    ]);
  });

  it('does not end the stream while the last window is missing', async () => {
    const draft = (a: DraftAsk): Promise<DraftReply> =>
      a.startMs === 0 ? Promise.resolve(reply(a)) : new Promise(() => undefined);
    const { media } = setup({ draft });
    await flush();
    expect(media.log).toContain('window 0');
    expect(media.ends).toEqual([]);
  });
});
