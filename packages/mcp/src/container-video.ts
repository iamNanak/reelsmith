/**
 * Composition root, video-link part: the user's own yt-dlp (never bundled, found when a link is
 * downloaded, not at start-up) and the sources folder under REELSMITH_HOME; a fake fetcher in
 * fake mode.
 */
import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import { createFakeVideoFetcher } from './adapters/fakes/fake-video-fetcher.adapter.js';
import { createFsSourceStore } from './adapters/fs-source-store.adapter.js';
import { createYtDlpVideoFetcher } from './adapters/video/ytdlp-video.adapter.js';
import type { BinaryLookup } from './container-real.js';
import type { SourceStore } from './ports/source-store.port.js';
import type { VideoFetcher } from './ports/video-fetcher.port.js';

export interface VideoKit {
  readonly videoFetcher: VideoFetcher;
  readonly sourceStore: SourceStore;
}

export function createVideoKit(options: {
  readonly real: boolean;
  /** `<REELSMITH_HOME>`: downloads land in `<home>/sources/youtube`. */
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Tests simulate a machine without yt-dlp or ffmpeg through `findBinary`. */
  readonly options: { readonly findBinary?: BinaryLookup };
}): VideoKit {
  const sourceStore = createFsSourceStore(options.home);
  if (!options.real) return { videoFetcher: createFakeVideoFetcher(), sourceStore };
  const lookup = options.options.findBinary ?? findBinary;
  return {
    sourceStore,
    videoFetcher: createYtDlpVideoFetcher({
      runner: createNodeProcessRunner(),
      findBinary: (name) => lookup(name, { ...options.env }),
    }),
  };
}
