import { engineError, err, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { DraftRenderer, DraftVideo } from '../../src/ports/draft-renderer.port.js';
import { ask, service, settle, useDraftHome } from './draft-reel-harness.js';

useDraftHome();

const KILLED = engineError('ENCODE_FAILED', 'ffmpeg was killed.');

/** A renderer that answers ENCODE_FAILED (not ABORTED) once its signal aborts, as a killed ffmpeg does. */
function killedOnAbort(): DraftRenderer {
  const killed = (req: { signal?: AbortSignal }) =>
    new Promise<Result<DraftVideo, EngineError>>((resolve) => {
      req.signal?.addEventListener('abort', () => {
        resolve(err(KILLED));
      });
    });
  return { video: killed, audio: () => Promise.resolve(err(KILLED)) };
}

describe('DraftService logs real failures, never cancellations', () => {
  it('a renderer that throws is logged once with its stack and answers INTERNAL', async () => {
    const s = service();
    const one = s.drafts.draft(ask());
    const two = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.crash(new Error('CanvasKit could not make a raster surface'));
    for (const answer of [await one, await two]) {
      expect(answer).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    }
    expect(s.logger.error).toHaveBeenCalledTimes(1);
    const [message, fields] = (s.logger.error.mock.calls[0] ?? []) as [string, { error: string }];
    expect(message).toBe('draft crashed');
    expect(fields.error).toMatch(/CanvasKit could not make a raster surface\n\s+at /u);
  });

  it('a draft that fails with an engine error is logged as a warning', async () => {
    const s = service();
    const answer = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.fail(engineError('ENCODE_FAILED', 'ffmpeg exited with 1'));
    expect(await answer).toMatchObject({ ok: false, error: { code: 'ENCODE_FAILED' } });
    expect(s.logger.warn).toHaveBeenCalledWith(
      'draft failed',
      expect.objectContaining({ code: 'ENCODE_FAILED', message: 'ffmpeg exited with 1' }),
    );
    expect(s.logger.error).not.toHaveBeenCalled();
  });

  it('a replaced or cancelled draft logs nothing', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask(), caller.signal);
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    const second = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    await settle();
    const third = s.drafts.draft(ask());
    expect(await second).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    await settle();
    s.videos.at(-1)?.finish();
    expect(await third).toMatchObject({ ok: true });
    await settle();
    expect(s.logger.warn).not.toHaveBeenCalled();
    expect(s.logger.error).not.toHaveBeenCalled();
  });

  it('a replaced draft whose ffmpeg was killed (a non-ABORTED error) logs nothing', async () => {
    const s = service({ renderer: killedOnAbort() });
    const first = s.drafts.draft(ask());
    await settle();
    void s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    await settle();
    expect(s.logger.warn).not.toHaveBeenCalled();
    expect(s.logger.error).not.toHaveBeenCalled();
  });

  it('a draft whose meta cannot be saved is logged and answers INTERNAL', async () => {
    const s = service();
    s.store.writeMeta = () => Promise.reject(new Error('disk full'));
    const answer = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    expect(await answer).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(s.logger.error).toHaveBeenCalledWith(
      'draft crashed',
      expect.objectContaining({ error: expect.stringContaining('disk full') as unknown }),
    );
  });

  it('an audio master that throws is logged and the window still answers', async () => {
    const s = service();
    const answer = s.drafts.draft(ask({ audio: true }));
    await settle();
    s.audios[0]?.crash(new Error('audio mix blew up'));
    s.videos[0]?.finish();
    expect(await answer).toMatchObject({ ok: true, value: { audioError: { code: 'INTERNAL' } } });
    expect(s.logger.error).toHaveBeenCalledWith(
      'draft crashed',
      expect.objectContaining({ error: expect.stringContaining('audio mix blew up') as unknown }),
    );
  });
});
