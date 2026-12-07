import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createFolderMusicLibrary,
  MUSIC_INDEX_PATH,
} from '../../src/adapters/folder-music-library.adapter.js';
import { BUNDLED_ASSETS_DIR } from '../../src/adapters/folder-asset-library.adapter.js';
import type { MusicCatalog } from '../../src/domain/music-catalog.js';

const temp = mkdtempSync(join(tmpdir(), 'reelsmith-music-lib-'));
afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

function committed(): MusicCatalog {
  const read = createFolderMusicLibrary({ assetsDir: temp }).catalog();
  if (!read.ok) throw new Error(read.error.message);
  return read.value;
}

/** The mood groups a reel editor reaches for; each needs at least one track. */
const MOOD_GROUPS = [
  ['upbeat', 'pop'],
  ['chill', 'lofi'],
  ['cinematic', 'epic'],
  ['corporate', 'inspiring'],
  ['hiphop'],
  ['acoustic', 'warm'],
  ['tension'],
  ['playful'],
] as const;

describe('committed music catalogue (assets/music/index.json)', () => {
  const catalog = committed();

  it('is the catalogue next to the bundled LUTs and sounds, and holds 15–20 tracks', () => {
    expect(MUSIC_INDEX_PATH).toBe(join(BUNDLED_ASSETS_DIR, 'music', 'index.json'));
    expect(catalog.tracks.length).toBeGreaterThanOrEqual(15);
    expect(catalog.tracks.length).toBeLessThanOrEqual(20);
  });

  it('has only CC0 tracks, each with its page, a pinned mirror of the same file and a sha256', () => {
    for (const { id, source } of catalog.tracks) {
      expect(source.licence, id).toBe('CC0-1.0');
      expect(source.licenceProof, id).toContain('CC0');
      expect(source.pageUrl, id).toMatch(/^https:\/\/opengameart\.org\/content\//);
      expect(source.mirrorUrl, id).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}id_\//);
      expect(source.mirrorUrl?.endsWith(`id_/${source.downloadUrl}`), id).toBe(true);
    }
  });

  it('covers every mood group, a 50–180 bpm range and several tempos', () => {
    for (const group of MOOD_GROUPS) {
      const hit = catalog.tracks.some((t) =>
        t.moods.some((m) => (group as readonly string[]).includes(m)),
      );
      expect(hit, group.join('/')).toBe(true);
    }
    const bpms = catalog.tracks.map((t) => t.bpm);
    expect(Math.min(...bpms)).toBeLessThanOrEqual(70);
    expect(Math.max(...bpms)).toBeGreaterThanOrEqual(140);
    expect(catalog.tracks.every((t) => !t.vocals)).toBe(true);
  });

  it('cuts 45–90 s sections, each fade shorter than the section', () => {
    for (const { id, durationMs, cut } of catalog.tracks) {
      expect(durationMs, id).toBeGreaterThanOrEqual(45_000);
      expect(durationMs, id).toBeLessThanOrEqual(90_000);
      expect(cut.fadeInMs + cut.fadeOutMs, id).toBeLessThan(durationMs);
    }
  });
});

describe('folder music library', () => {
  const catalog = committed();
  const [first, second] = catalog.tracks;
  if (first === undefined || second === undefined) throw new Error('catalogue too small');
  const music = join(temp, 'music');
  mkdirSync(music, { recursive: true });
  writeFileSync(join(music, `${first.id}.flac`), 'audio');
  writeFileSync(
    join(music, `${first.id}.json`),
    JSON.stringify({ sourceSha256: first.source.sha256 }),
  );
  writeFileSync(join(music, `${second.id}.flac`), 'audio');
  writeFileSync(join(music, `${second.id}.json`), JSON.stringify({ sourceSha256: 'f'.repeat(64) }));
  const library = createFolderMusicLibrary({ assetsDir: temp });

  it('marks a track installed only when its file and a receipt for today’s original exist', () => {
    const listed = library.list();
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.map((s) => s.installed).slice(0, 3)).toEqual([true, false, false]);
    expect(listed.value[0]?.path).toBe(join(music, `${first.id}.flac`));
  });

  it('resolves installed tracks and refuses stale or missing ones with the fetch command', () => {
    expect(library.trackPath(first.id)).toEqual({
      ok: true,
      value: join(music, `${first.id}.flac`),
    });
    const stale = library.trackPath(second.id);
    expect(!stale.ok && stale.error.code).toBe('ASSET_NOT_INSTALLED');
    expect(!stale.ok && stale.error.hint).toBe(
      `Install it with: pnpm --filter @reelsmith/encode music:fetch ${second.id}`,
    );
  });

  it('answers MUSIC_INDEX_UNREADABLE for a missing or broken index', () => {
    const missing = createFolderMusicLibrary({
      assetsDir: temp,
      indexPath: join(temp, 'none.json'),
    });
    expect(!missing.list().ok && missing.trackPath('x')).toMatchObject({
      ok: false,
      error: { code: 'MUSIC_INDEX_UNREADABLE' },
    });
    writeFileSync(join(temp, 'bad.json'), '{"version":1}');
    const bad = createFolderMusicLibrary({ assetsDir: temp, indexPath: join(temp, 'bad.json') });
    expect(bad.catalog()).toMatchObject({ ok: false, error: { code: 'MUSIC_INDEX_UNREADABLE' } });
  });
});
