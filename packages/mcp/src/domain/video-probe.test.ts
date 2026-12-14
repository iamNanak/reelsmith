import { describe, expect, it } from 'vitest';
import { parseProbe, refusalOf, type VideoInfo } from './video-probe.js';

const real = {
  id: 'dY7Gt90_O98',
  title: 'A short talk',
  channel: 'Some Channel',
  uploader: 'ignored',
  duration: 343,
  live_status: 'not_live',
  availability: 'public',
  age_limit: 0,
  license: null,
  formats: [{ format_id: '18' }],
  requested_formats: [
    { format_id: '137', filesize: 88869445, tbr: 2000 },
    { format_id: '140-9', filesize: 5555365, tbr: 128 },
  ],
};

function info(patch: Partial<VideoInfo> = {}): VideoInfo {
  const parsed = parseProbe(real);
  if (!parsed.ok) throw new Error('fixture broke');
  return { ...parsed.value, ...patch };
}

describe('parseProbe', () => {
  it('reads the real-shaped fixture and ignores extra fields', () => {
    expect(parseProbe(real)).toEqual({
      ok: true,
      value: {
        videoId: 'dY7Gt90_O98',
        title: 'A short talk',
        channel: 'Some Channel',
        durationSec: 343,
        liveStatus: 'not_live',
        availability: 'public',
        ageLimit: 0,
        estimatedBytes: 88869445 + 5555365,
      },
    });
  });

  it('keeps a licence when there is one', () => {
    const r = parseProbe({
      ...real,
      license: 'Creative Commons Attribution license (reuse allowed)',
    });
    expect(r.ok && r.value.licence).toBe('Creative Commons Attribution license (reuse allowed)');
  });

  it('falls back to uploader when channel is missing, and fills defaults', () => {
    const r = parseProbe({ id: 'dY7Gt90_O98', title: 'T', uploader: 'Up', duration: 10 });
    expect(r).toMatchObject({
      ok: true,
      value: { channel: 'Up', liveStatus: 'not_live', availability: 'public', ageLimit: 0 },
    });
    expect(r.ok && r.value.estimatedBytes).toBeUndefined();
  });

  it('uses filesize_approx, then bitrate times duration, per format', () => {
    const r = parseProbe({
      ...real,
      requested_formats: [{ filesize_approx: 1000 }, { tbr: 800 }, { format_id: 'none' }],
    });
    expect(r.ok && r.value.estimatedBytes).toBe(1000 + (800 * 1000 * 343) / 8);
  });

  it('treats a filesize of 0 as unknown and falls back to the estimate', () => {
    const r = parseProbe({
      ...real,
      requested_formats: [{ filesize: 0, filesize_approx: 1000 }],
    });
    expect(r.ok && r.value.estimatedBytes).toBe(1000);
    const top = parseProbe({ id: 'dY7Gt90_O98', title: 'T', duration: 10, filesize: 0 });
    expect(top.ok && top.value.estimatedBytes).toBeUndefined();
  });

  it('uses the top-level size when there are no requested formats', () => {
    const r = parseProbe({
      id: 'dY7Gt90_O98',
      title: 'T',
      channel: 'C',
      duration: 10,
      filesize_approx: 777,
    });
    expect(r.ok && r.value.estimatedBytes).toBe(777);
  });

  it('reads a missing duration as 0 so refusalOf can catch it', () => {
    const r = parseProbe({ id: 'dY7Gt90_O98', title: 'T', channel: 'C' });
    expect(r.ok && r.value.durationSec).toBe(0);
  });

  it.each([null, 'text', 42, [], {}, { id: 5 }, { id: 'dY7Gt90_O98' }])(
    'turns %j into DOWNLOAD_FAILED',
    (json) => {
      const r = parseProbe(json);
      expect(!r.ok && r.error.code).toBe('DOWNLOAD_FAILED');
      expect(!r.ok && r.error.message).toBe('yt-dlp returned unreadable video details.');
    },
  );
});

describe('refusalOf', () => {
  it('lets a normal public video through', () => {
    expect(refusalOf(info())).toBeUndefined();
  });
  it.each(['is_live', 'is_upcoming', 'post_live'])('refuses live status %s', (liveStatus) => {
    expect(refusalOf(info({ liveStatus }))?.code).toBe('LINK_LIVE');
  });
  it('refuses private', () => {
    expect(refusalOf(info({ availability: 'private' }))?.code).toBe('LINK_PRIVATE');
  });
  it.each(['premium_only', 'subscriber_only'])('refuses %s as members only', (availability) => {
    expect(refusalOf(info({ availability }))?.code).toBe('LINK_MEMBERS_ONLY');
  });
  it('refuses needs_auth and age limited videos as sign-in', () => {
    expect(refusalOf(info({ availability: 'needs_auth' }))?.code).toBe('LINK_SIGN_IN');
    expect(refusalOf(info({ ageLimit: 18 }))?.code).toBe('LINK_SIGN_IN');
  });
  it('refuses a missing or sub-second duration', () => {
    expect(refusalOf(info({ durationSec: 0 }))?.code).toBe('LINK_NO_DURATION');
    expect(refusalOf(info({ durationSec: 0.5 }))?.code).toBe('LINK_NO_DURATION');
    expect(refusalOf(info({ durationSec: 1 }))).toBeUndefined();
  });
  it('gives every refusal a message and a hint, and live says to try after the stream ends', () => {
    const live = refusalOf(info({ liveStatus: 'is_live' }));
    expect(live?.hint).toMatch(/after the stream ends/i);
    for (const patch of [{ availability: 'private' }, { ageLimit: 18 }, { durationSec: 0 }]) {
      const e = refusalOf(info(patch));
      expect(e?.message).toBeTruthy();
      expect(e?.hint).toBeTruthy();
    }
  });
});
