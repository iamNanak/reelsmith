import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFolderMusicLibrary } from '@reelsmith/encode';
import { afterAll, describe, expect, it } from 'vitest';
import { createEncodeMusicLibrary } from '../../src/adapters/real/encode-music-library.adapter.js';
import { createFakeMusicLibrary } from '../../src/adapters/fakes/fake-engine.adapter.js';
import { musicLibraryContract } from './music-library.contract.js';

const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** The committed catalogue over a temp assets folder where only its first track is installed. */
async function encodeBacked() {
  const assetsDir = await mkdtemp(join(tmpdir(), 'reelsmith-music-'));
  dirs.push(assetsDir);
  const encodeLibrary = createFolderMusicLibrary({ musicDir: join(assetsDir, 'music') });
  const catalog = encodeLibrary.catalog();
  if (!catalog.ok) throw new Error(catalog.error.message);
  const [first, second] = catalog.value.tracks;
  if (first === undefined || second === undefined) throw new Error('catalogue too small');
  await mkdir(join(assetsDir, 'music'), { recursive: true });
  await writeFile(join(assetsDir, 'music', `${first.id}.flac`), 'processed audio');
  const receipt = { id: first.id, sourceSha256: first.source.sha256 };
  await writeFile(join(assetsDir, 'music', `${first.id}.json`), JSON.stringify(receipt));
  return {
    library: createEncodeMusicLibrary(encodeLibrary),
    encodeLibrary,
    installedId: first.id,
    missingId: second.id,
  };
}

musicLibraryContract('fake', () =>
  Promise.resolve({
    library: createFakeMusicLibrary(),
    installedId: 'lofi-warm-01',
    missingId: 'trailer-01',
  }),
);

musicLibraryContract('encode catalogue', encodeBacked);

describe('encode-backed music for render', () => {
  it('resolves an installed track to its file and a missing one to ASSET_NOT_INSTALLED with the install_assets call', async () => {
    const { encodeLibrary, installedId, missingId } = await encodeBacked();
    const installed = encodeLibrary.trackPath(installedId);
    expect(installed.ok && installed.value.endsWith(`${installedId}.flac`)).toBe(true);
    const missing = encodeLibrary.trackPath(missingId);
    expect(!missing.ok && missing.error).toMatchObject({
      code: 'ASSET_NOT_INSTALLED',
      hint: `Tell the user the size, then call install_assets {"ids":["music:${missingId}"]} and try again.`,
    });
    const typo = encodeLibrary.trackPath(`${installedId}x`);
    expect(!typo.ok && typo.error.code).toBe('MUSIC_TRACK_NOT_FOUND');
    expect(!typo.ok && typo.error.message).toContain(`Did you mean "${installedId}"?`);
  });

  it('lists the 15–20 catalogue tracks, none installed in an empty folder', async () => {
    const assetsDir = await mkdtemp(join(tmpdir(), 'reelsmith-music-'));
    dirs.push(assetsDir);
    const tracks = await createEncodeMusicLibrary(
      createFolderMusicLibrary({ musicDir: join(assetsDir, 'music') }),
    ).listTracks();
    expect(tracks.length).toBeGreaterThanOrEqual(15);
    expect(tracks.every((track) => !track.installed)).toBe(true);
  });
});
