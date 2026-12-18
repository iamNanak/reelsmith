import { basename } from 'node:path';
import { engineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { AUDIO, ask, service, settle, useDraftHome } from './draft-reel-harness.js';

useDraftHome();

describe('DraftService races and inputs', () => {
  it('a window replaced while the master builds leaves the master to finish into the cache', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    const seek = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    await settle();
    expect(s.audios[0]?.req.signal?.aborted).toBe(false);
    s.videos[1]?.finish();
    s.audios[0]?.finish();
    expect(await seek).toMatchObject({ ok: true });
    await settle();
    const later = await s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000, audio: true }));
    expect(later).toMatchObject({ ok: true, value: { cached: true, audioMime: AUDIO.mime } });
    expect(s.audios).toHaveLength(1);
  });

  it('a failed audio master still answers the drawn window, with audioError', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    s.audios[0]?.fail(engineError('MUSIC_TRACK_NOT_FOUND', 'no track'));
    s.videos[0]?.finish();
    const answer = await first;
    expect(answer).toMatchObject({
      ok: true,
      value: { frameCount: 90, audioError: { code: 'MUSIC_TRACK_NOT_FOUND' } },
    });
    expect(answer.ok && answer.value.audioPath).toBeUndefined();
  });

  it('an already aborted caller is cancelled without replacing the running draft', async () => {
    const s = service();
    const running = s.drafts.draft(ask());
    await settle();
    const caller = new AbortController();
    caller.abort();
    const late = await s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }), caller.signal);
    expect(late).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.videos[0]?.req.signal?.aborted).toBe(false);
    s.videos[0]?.finish();
    expect(await running).toMatchObject({ ok: true });
  });

  it('a window outside the reel is refused without replacing the running draft', async () => {
    const s = service();
    const running = s.drafts.draft(ask());
    await settle();
    const bad = await s.drafts.draft(ask({ startMs: 600_000, endMs: 606_000 }));
    expect(bad).toMatchObject({ ok: false, error: { code: 'DRAFT_OUT_OF_RANGE' } });
    expect(s.videos).toHaveLength(1);
    s.videos[0]?.finish();
    expect(await running).toMatchObject({ ok: true });
  });

  it('a window asked again while its replaced run unwinds writes to its own file', async () => {
    const s = service();
    const a = s.drafts.draft(ask());
    await settle();
    const b = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    await settle();
    const again = s.drafts.draft(ask());
    await settle();
    expect(s.videos).toHaveLength(3);
    expect(s.videos[2]?.req.outPath).not.toBe(s.videos[0]?.req.outPath);
    s.videos[2]?.finish();
    const answer = await again;
    expect(answer.ok && answer.value.videoPath).toBe(
      s.store.pathOf(basename(answer.ok ? answer.value.videoPath : '')),
    );
    expect(answer.ok && answer.value.videoPath).not.toBe(s.videos[2]?.req.outPath);
    const names = (await s.store.list()).map((file) => file.name);
    expect(names.filter((name) => !name.endsWith('.json'))).toEqual([
      basename(answer.ok ? answer.value.videoPath : ''),
    ]);
    await Promise.all([a, b]);
  });

  it('a changed style, shot list or B-roll file is a new draft', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    await first;
    s.stamps.shots = '120:5';
    const second = s.drafts.draft(ask());
    await settle();
    expect(s.videos).toHaveLength(2);
    s.videos[1]?.finish();
    expect(await second).toMatchObject({ ok: true, value: { cached: false } });
    s.stamps.style = 'style-2';
    const third = s.drafts.draft(ask());
    await settle();
    expect(s.videos).toHaveLength(3);
    s.videos[2]?.finish();
    await third;
  });
  it('a caller that aborts mid-master leaves the master to finish into the cache', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask({ audio: true }), caller.signal);
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    const seek = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    await settle();
    expect(s.audios[0]?.req.signal?.aborted).toBe(false);
    s.videos.at(-1)?.finish();
    s.audios[0]?.finish();
    expect(await seek).toMatchObject({ ok: true });
    await settle();
    const later = await s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000, audio: true }));
    expect(later).toMatchObject({ ok: true, value: { audioMime: AUDIO.mime } });
    expect(s.audios).toHaveLength(1);
  });

  it('a temp file that cannot be removed never fails a finished draft', async () => {
    const s = service();
    const remove = s.store.remove.bind(s.store);
    s.store.remove = (name) =>
      name.includes('.r') ? Promise.reject(new Error('EPERM')) : remove(name);
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    expect(await first).toMatchObject({ ok: true, value: { cached: false } });
  });
  it('a changed catalogue beat draws a new window for a plan with music, and only then', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    expect(await first).toMatchObject({ ok: true });
    expect(s.inputs.beatsStamp).toHaveBeenCalledTimes(1);
    expect(await s.drafts.draft(ask())).toMatchObject({
      ok: true,
      value: { cached: true },
    });
    s.stamps.beats = 'beats-2';
    const second = s.drafts.draft(ask());
    await settle();
    expect(s.videos).toHaveLength(2);
    s.videos[1]?.finish();
    expect(await second).toMatchObject({ ok: true, value: { cached: false } });
    s.inputs.beatsStamp.mockClear();
    const plain = s.drafts.draft(ask({ planId: 'pl-quiet' }));
    await settle();
    s.videos[2]?.finish();
    await plain;
    expect(s.inputs.beatsStamp).not.toHaveBeenCalled();
  });

  it('a changed music or sound file builds a new audio master', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    s.videos[0]?.finish();
    s.audios[0]?.finish();
    await first;
    s.stamps.sounds = 'sounds-2';
    const second = s.drafts.draft(ask({ audio: true }));
    await settle();
    expect(s.audios).toHaveLength(2);
    s.audios[1]?.finish();
    expect(await second).toMatchObject({ ok: true, value: { cached: true } });
  });
});
