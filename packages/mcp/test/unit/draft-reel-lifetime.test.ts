import { describe, expect, it } from 'vitest';
import { AUDIO, ask, service, settle, useDraftHome } from './draft-reel-harness.js';

useDraftHome();

describe('DraftService lifetime', () => {
  it('a caller aborting after its window, while the master builds, leaves it to finish', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask({ audio: true }), caller.signal);
    await settle();
    s.videos[0]?.finish();
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.audios[0]?.req.signal?.aborted).toBe(false);
    s.audios[0]?.finish();
    await settle();
    const later = await s.drafts.draft(ask({ audio: true }));
    expect(later).toMatchObject({ ok: true, value: { cached: true, audioMime: AUDIO.mime } });
    expect(s.audios).toHaveLength(1);
  });

  it('stop() aborts the running window and master, and refuses later drafts', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    await s.drafts.stop();
    expect(s.videos[0]?.req.signal?.aborted).toBe(true);
    expect(s.audios[0]?.req.signal?.aborted).toBe(true);
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    const after = await s.drafts.draft(ask());
    expect(after).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.videos).toHaveLength(1);
  });

  it('walks the style folder once per draft; the audio key reuses its stamp', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    s.videos[0]?.finish();
    s.audios[0]?.finish();
    await first;
    expect(s.inputs.styleStamp).toHaveBeenCalledTimes(1);
    const soundsAsk: unknown = (s.inputs.soundsStamp.mock.calls[0] as unknown[] | undefined)?.[0];
    expect(soundsAsk).not.toHaveProperty('styleId');
    s.stamps.style = 'style-2';
    const second = s.drafts.draft(ask({ audio: true }));
    await settle();
    expect(s.audios).toHaveLength(2);
    s.videos[1]?.finish();
    s.audios[1]?.finish();
    expect(await second).toMatchObject({ ok: true });
  });
});

describe('DraftService stop() during prepare', () => {
  it('a draft still preparing when stop() runs creates no run and answers ABORTED', async () => {
    const s = service();
    const pending = s.drafts.draft(ask({ audio: true }));
    await s.drafts.stop();
    expect(await pending).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    await settle();
    expect(s.videos).toHaveLength(0);
    expect(s.audios).toHaveLength(0);
  });
});
