import { open } from 'node:fs/promises';
import { ok } from '@reelsmith/schema';
import { FAKE_VIDEO_MARK } from './fake-video-fetcher.adapter.js';
import type { ClipInspector } from '../../ports/clip-inspector.port.js';

/** Every clip is 8 s of wide 1920×1080 video, liveliest from 1.5 s (0 when the line is longer). */
export function createFakeClipInspector(): ClipInspector {
  return {
    inspect: ({ spanMs }) =>
      Promise.resolve(
        ok({ durationMs: 8000, width: 1920, height: 1080, startMs: spanMs < 6500 ? 1500 : 0 }),
      ),
  };
}

const HEAD_BYTES = 64;

/** The first bytes of a file as text ('' when it cannot be read); real clips can be huge. */
async function readHead(path: string): Promise<string> {
  const handle = await open(path, 'r').catch(() => undefined);
  if (handle === undefined) return '';
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.toString('utf8', 0, bytesRead);
  } catch {
    return '';
  } finally {
    await handle.close();
  }
}

/**
 * The fake inspector for fake mode: a placeholder download (fake video fetcher) reports the
 * length it stands for, so the download worker's length check agrees; any other file is 8 s.
 */
export function createFakeSourceInspector(): ClipInspector {
  const fallback = createFakeClipInspector();
  return {
    inspect: async (req) => {
      const text = await readHead(req.path);
      if (!text.startsWith(FAKE_VIDEO_MARK)) return fallback.inspect(req);
      const durationMs = Number(text.slice(FAKE_VIDEO_MARK.length));
      if (!Number.isFinite(durationMs)) return fallback.inspect(req);
      return ok({ durationMs, width: 1920, height: 1080, startMs: 0 });
    },
  };
}
