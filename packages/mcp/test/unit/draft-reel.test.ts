import { basename } from 'node:path';
import { engineError, err } from '@reelsmith/schema';
import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO,
  VIDEO,
  ask,
  finalPath,
  service,
  settle,
  useDraftHome,
} from './draft-reel-harness.js';

useDraftHome();

describe('DraftService', () => {
  it('second identical draft is cached', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    expect(await first).toMatchObject({ ok: true, value: { cached: false, firstFrame: 0 } });
    const touch = vi.spyOn(s.store, 'touch');
    const second = await s.drafts.draft(ask());
    expect(second).toMatchObject({ ok: true, value: { cached: true, frameCount: 90 } });
    expect(s.videos).toHaveLength(1);
    expect(touch).toHaveBeenCalled();
    expect(second.ok && second.value.videoPath).toBe(finalPath(s.videos[0]?.req.outPath));
  });

  it('a different window aborts the running one (latest wins)', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    await settle();
    const second = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    expect(await first).toEqual(err(engineError('ABORTED', 'A newer draft replaced this one.')));
    expect(s.videos[0]?.req.signal?.aborted).toBe(true);
    await settle();
    s.videos[1]?.finish();
    expect(await second).toMatchObject({ ok: true, value: { cached: false } });
  });

  it('the same key joins the running draft', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    const second = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    const [a, b] = await Promise.all([first, second]);
    expect(s.videos).toHaveLength(1);
    expect(a.ok && b.ok && a.value.videoPath === b.value.videoPath).toBe(true);
  });

  it('the same window with and without audio is one draft', async () => {
    const s = service();
    const fast = s.drafts.draft(ask());
    const full = s.drafts.draft(ask({ audio: true }));
    await settle();
    s.videos[0]?.finish();
    s.audios[0]?.finish();
    expect(await fast).toMatchObject({ ok: true });
    expect(await full).toMatchObject({ ok: true, value: { audioMime: AUDIO.mime } });
    expect(s.videos).toHaveLength(1);
  });

  it('a caller abort with no other waiter aborts the work', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask(), caller.signal);
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.videos[0]?.req.signal?.aborted).toBe(true);
  });

  it('one caller aborting leaves the work running for another waiter', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask(), caller.signal);
    const second = s.drafts.draft(ask());
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.videos[0]?.req.signal?.aborted).toBe(false);
    s.videos[0]?.finish();
    expect(await second).toMatchObject({ ok: true });
  });

  it('audio master is built once per audio key and survives a caption edit', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    expect(s.videos).toHaveLength(1);
    expect(s.audios).toHaveLength(1);
    s.videos[0]?.finish();
    s.audios[0]?.finish();
    expect(await first).toMatchObject({
      ok: true,
      value: { audioMime: AUDIO.mime, audioPrimingSec: 0.044 },
    });
    const second = s.drafts.draft(ask({ planId: 'pl-two', audio: true }));
    await settle();
    s.videos[1]?.finish();
    const answer = await second;
    expect(s.audios).toHaveLength(1);
    expect(answer).toMatchObject({
      ok: true,
      value: { audioPath: finalPath(s.audios[0]?.req.outPath) },
    });
  });

  it('a newer window never aborts the audio master', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    const second = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000, audio: true }));
    await settle();
    expect(s.audios[0]?.req.signal?.aborted).toBe(false);
    expect(s.audios).toHaveLength(1);
    s.videos[1]?.finish();
    s.audios[0]?.finish();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(await second).toMatchObject({ ok: true, value: { audioMime: AUDIO.mime } });
  });

  it('a bad look is the same error render gives', async () => {
    const s = service();
    const look = { emojiOverrides: [{ word: 1, emoji: 'not-an-emoji' }] };
    const result = await s.drafts.draft(ask({ look }));
    expect(result).toMatchObject({ ok: false, error: { code: 'EMOJI_UNKNOWN' } });
    expect(s.videos).toHaveLength(0);
  });

  it('writes meta then prunes with the new files kept', async () => {
    const s = service();
    for (let k = 0; k < 301; k++) s.store.write(`v-old-${String(k)}.mp4`, 1);
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    const answer = await first;
    if (!answer.ok) throw new Error(answer.error.message);
    const name = basename(answer.value.videoPath);
    const names = (await s.store.list()).map((file) => file.name);
    expect(names).toContain(name);
    expect(names).toContain(`${name}.json`);
    expect(names).not.toContain('v-old-0.mp4');
    expect(names).not.toContain('v-old-1.mp4');
    expect(await s.store.readMeta(name)).toEqual(VIDEO);
  });

  it('start removes stale drafts and parts', async () => {
    const s = service();
    s.store.write('v-x.mp4.part', 1);
    s.store.write('v-y.mp4', 1);
    await s.drafts.start();
    const names = (await s.store.list()).map((file) => file.name);
    expect(names).toEqual(['v-y.mp4']);
  });
});
