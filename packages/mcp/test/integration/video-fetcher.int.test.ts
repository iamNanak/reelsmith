/**
 * The VideoFetcher contract against the real yt-dlp. Runs only when REELSMITH_TEST_YT_URL is set
 * to a YouTube link (and yt-dlp is installed); it needs the network and is not part of CI.
 * It downloads a 10-second part to keep the run short.
 */
import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import { describe, vi } from 'vitest';
import { createYtDlpVideoFetcher } from '../../src/adapters/video/ytdlp-video.adapter.js';
import { parseVideoLink } from '../../src/domain/video-link.js';
import { videoFetcherContract } from '../contract/video-fetcher.contract.js';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';

const link = process.env['REELSMITH_TEST_YT_URL'];
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS });

describe.skipIf(link === undefined || link === '')('real yt-dlp (REELSMITH_TEST_YT_URL)', () => {
  videoFetcherContract('real (yt-dlp)', () => {
    const parsed = parseVideoLink(link ?? '');
    if (!parsed.ok) throw new Error(parsed.error.message);
    return Promise.resolve({
      fetcher: createYtDlpVideoFetcher({
        runner: createNodeProcessRunner(),
        findBinary: (name) => findBinary(name),
      }),
      url: parsed.value.url,
      videoId: parsed.value.videoId,
      range: { fromSec: 60, toSec: 70 },
    });
  });
});
