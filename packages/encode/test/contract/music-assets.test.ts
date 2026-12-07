import { readFileSync } from 'node:fs';
import { checkManifest } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import {
  musicAssetManifest,
  musicInstallCall,
  musicTrackIdOf,
} from '../../src/domain/music-assets.js';
import { parseMusicCatalog } from '../../src/domain/music-catalog.js';

const index = readFileSync(new URL('../../assets/music/index.json', import.meta.url), 'utf8');
const catalog = parseMusicCatalog(index);
if (!catalog.ok) throw new Error(catalog.error.message);

describe('music as an asset kind', () => {
  it('turns every catalogue track into a valid store entry with its mirror', () => {
    const manifest = musicAssetManifest(catalog.value);
    expect(checkManifest(manifest).ok).toBe(true);
    expect(manifest.entries).toHaveLength(catalog.value.tracks.length);
    const [track] = catalog.value.tracks;
    const [entry] = manifest.entries;
    if (track === undefined || entry === undefined) throw new Error('empty catalogue');
    expect(entry).toMatchObject({
      id: `music:${track.id}`,
      kind: 'music',
      licence: 'CC0-1.0',
      sourcePage: track.source.pageUrl,
      files: [
        {
          path: `originals/${track.id}${track.source.extension}`,
          url: track.source.downloadUrl,
          sha256: track.source.sha256,
          size: track.source.bytes,
        },
      ],
    });
    expect(entry.files[0]?.mirrors).toEqual(
      track.source.mirrorUrl === undefined ? undefined : [track.source.mirrorUrl],
    );
    expect(musicTrackIdOf(entry.id)).toBe(track.id);
  });

  it('names the install_assets call', () => {
    expect(musicInstallCall(['a', 'b'])).toBe('install_assets {"ids":["music:a","music:b"]}');
  });
});
