import type { BrollClipSource } from '@reelsmith/render';
import type { BrollClipFrames, Encode } from '@reelsmith/encode';

/** The slice of @reelsmith/encode's `Encode` this adapter uses. */
export type BrollClipEngine = Pick<Encode, 'openBrollClip'>;

/**
 * render's `BrollClipSource` on encode's `openBrollClip`: render never imports encode, so mcp
 * joins them. The request and frames have the same shape; fields are copied one by one so a
 * change on either side shows up here as a type error.
 */
export function createEncodeBrollClips(engine: BrollClipEngine): BrollClipSource {
  return {
    open: async (req) => {
      const opened = await engine.openBrollClip({
        path: req.path,
        trimStartMs: req.trimStartMs,
        rate: { num: req.rate.num, den: req.rate.den },
        frames: req.frames,
        box: { width: req.box.width, height: req.box.height },
        mode: req.mode,
        ...(req.focus === undefined ? {} : { focus: req.focus }),
        loop: req.loop,
        ...(req.signal === undefined ? {} : { signal: req.signal }),
      });
      if (!opened.ok) return opened;
      const clip: BrollClipFrames = opened.value;
      return { ok: true, value: { frames: () => clip.frames(), close: () => clip.close() } };
    },
  };
}
