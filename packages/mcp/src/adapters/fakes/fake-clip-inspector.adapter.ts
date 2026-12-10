import { ok } from '@reelsmith/schema';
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
