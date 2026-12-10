import type { Encode } from '@reelsmith/encode';
import type { ClipInspector } from '../../ports/clip-inspector.port.js';

/** ClipInspector over encode's inspectClip (ffprobe, then a tiny grey-frame motion scan). */
export function createEncodeClipInspector(encode: Pick<Encode, 'inspectClip'>): ClipInspector {
  return {
    inspect: ({ path, spanMs, signal }) =>
      encode.inspectClip(signal === undefined ? { path, spanMs } : { path, spanMs, signal }),
  };
}
