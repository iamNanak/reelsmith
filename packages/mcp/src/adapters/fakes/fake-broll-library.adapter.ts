import { engineError, err, ok } from '@reelsmith/schema';
import type { BrollCandidate, BrollLibrary } from '../../ports/broll-library.port.js';

/** A tiny JPEG header: enough for a thumbnail block. */
const THUMB = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-|-$/gu, '') || 'picture'
  );
}

function fakeCandidate(query: string, n: number): BrollCandidate {
  const tall = n % 2 === 0;
  return {
    id: `openverse:fake-${slug(query)}-${String(n)}`,
    source: 'openverse',
    title: `${query} ${String(n)}`,
    creator: 'Fake Creator',
    licence: 'CC0 1.0',
    licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourcePage: `https://example.org/${slug(query)}/${String(n)}`,
    width: tall ? 683 : 1024,
    height: tall ? 1024 : 683,
  };
}

/** A clip in the user's folder: `folder:<name>.mp4` fetches as one. */
function fakeClip(id: string) {
  const name = id.slice('folder:'.length);
  const path = `/fake/broll/${name}`;
  const candidate = { id, source: 'folder' as const, title: name, licence: 'your own', path };
  return ok({ candidate: { ...candidate, video: true }, path, downloadedBytes: 0 });
}

/** Deterministic pictures for every search, no network: tools tests and REELSMITH_FAKE. */
export function createFakeBrollLibrary(): BrollLibrary {
  return {
    search(query, options) {
      const count = Math.min(options.limit, 3);
      return Promise.resolve(
        ok(Array.from({ length: count }, (_, i) => fakeCandidate(query, i + 1))),
      );
    },
    fetch(id) {
      if (/^folder:[\w-]+\.mp4$/u.test(id)) return Promise.resolve(fakeClip(id));
      const match = /^openverse:fake-(.+)-(\d+)$/u.exec(id);
      if (match === null) {
        return Promise.resolve(
          err(
            engineError(
              'BROLL_UNKNOWN',
              `No B-roll picture "${id}".`,
              'Use an id find_broll returned.',
            ),
          ),
        );
      }
      const candidate = fakeCandidate(match[1] ?? '', Number(match[2]));
      const path = `/fake/broll/${match[1] ?? ''}-${match[2] ?? ''}.jpg`;
      return Promise.resolve(
        ok({
          candidate,
          path,
          recordPath: path.replace(/\.jpg$/u, '.json'),
          downloadedBytes: 1000,
        }),
      );
    },
    thumbnail() {
      return Promise.resolve({ data: THUMB, mimeType: 'image/jpeg' });
    },
  };
}
