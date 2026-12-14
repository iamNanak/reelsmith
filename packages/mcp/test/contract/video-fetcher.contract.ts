import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SourceRange } from '../../src/domain/time-range.js';
import type { VideoFetcher } from '../../src/ports/video-fetcher.port.js';

export interface VideoFetcherSubject {
  readonly fetcher: VideoFetcher;
  readonly url: string;
  readonly videoId: string;
  /** Keeps a real run short. */
  readonly range?: SourceRange;
}

function requestFor(s: VideoFetcherSubject, folder: string) {
  return {
    url: s.url,
    videoId: s.videoId,
    folder,
    ...(s.range === undefined ? {} : { range: s.range }),
  };
}

export function videoFetcherContract(
  name: string,
  setup: () => Promise<VideoFetcherSubject>,
): void {
  describe(`VideoFetcher contract: ${name}`, () => {
    let s: VideoFetcherSubject;
    let root: string;
    beforeAll(async () => {
      s = await setup();
      root = await mkdtemp(join(tmpdir(), 'reelsmith-video-contract-'));
    });
    afterAll(async () => {
      await rm(root, { recursive: true, force: true });
    });

    it('probe returns the details of that video', async () => {
      const r = await s.fetcher.probe(s.url);
      if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
      expect(r.value.videoId).toBe(s.videoId);
      expect(r.value.durationSec).toBeGreaterThan(0);
    });

    it('download writes a non-empty file named after the video id', async () => {
      const folder = join(root, 'ok');
      const r = await s.fetcher.download(requestFor(s, folder));
      if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
      expect(r.value.path).toContain(s.videoId);
      expect((await stat(r.value.path)).size).toBeGreaterThan(0);
    });

    it('an already-aborted download says ABORTED and leaves no file', async () => {
      const folder = join(root, 'aborted');
      const r = await s.fetcher.download(requestFor(s, folder), { signal: AbortSignal.abort() });
      expect(!r.ok && r.error.code).toBe('ABORTED');
      const left = await readdir(folder).catch(() => [] as string[]);
      expect(left.filter((f) => f.includes(s.videoId))).toEqual([]);
    });
  });
}
