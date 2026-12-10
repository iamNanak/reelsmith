import { musicNotInstalled } from './music-assets.js';
import { describe, expect, it } from 'vitest';
import {
  findMusicTrack,
  MusicCatalogSchema,
  parseMusicCatalog,
  type MusicCatalog,
} from './music-catalog.js';

const SHA = 'a'.repeat(64);

function track(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'sunny-city',
    title: 'Sunny City',
    author: 'MintoDog',
    moods: ['upbeat', 'pop'],
    bpm: 120,
    bpmAlternatives: [60],
    tempoConfidence: 0.33,
    firstBeatMs: 120,
    energy: 'high',
    vocals: false,
    durationMs: 60_000,
    note: 'Sax and piano.',
    source: {
      pageUrl: 'https://opengameart.org/content/sunny-city',
      downloadUrl: 'https://opengameart.org/sites/default/files/sunny_city_bpm120_0.ogg',
      licence: 'CC0-1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      licenceProof: 'OpenGameArt "License(s): CC0"',
      retrieved: '2026-12-07',
      sha256: SHA,
      bytes: 2_731_622,
      extension: '.ogg',
    },
    cut: { startMs: 0, fadeInMs: 20, fadeOutMs: 2500 },
    ...over,
  };
}

const processing = {
  sampleRate: 48_000,
  channels: 2,
  codec: 'flac',
  extension: '.flac',
  loudnessLufs: -18,
  truePeakDb: -1.5,
  durationToleranceMs: 50,
  loudnessToleranceLu: 1,
};

function catalog(tracks: Record<string, unknown>[]): string {
  return JSON.stringify({ version: 1, processing, tracks });
}

function parsed(tracks: Record<string, unknown>[]): MusicCatalog {
  const result = parseMusicCatalog(catalog(tracks));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('music catalogue schema', () => {
  it('accepts a CC0 track and fills the defaults (repeat 1)', () => {
    const [only] = parsed([track()]).tracks;
    expect(only?.cut.repeat).toBe(1);
    expect(only?.source.licence).toBe('CC0-1.0');
  });

  it('accepts only CC0: CC-BY or any other licence fails', () => {
    const ccBy = track({ source: { ...(track()['source'] as object), licence: 'CC-BY-4.0' } });
    const result = parseMusicCatalog(catalog([ccBy]));
    expect(!result.ok && result.error.code).toBe('MUSIC_INDEX_UNREADABLE');
    expect(!result.ok && result.error.message).toContain('tracks.0.source.licence');
  });

  it('rejects duplicate ids, a non-kebab id, a bad sha256 and an unknown mood', () => {
    expect(MusicCatalogSchema.safeParse(JSON.parse(catalog([track(), track()]))).success).toBe(
      false,
    );
    expect(parseMusicCatalog(catalog([track({ id: 'Sunny City' })])).ok).toBe(false);
    const badSha = { ...(track()['source'] as object), sha256: 'abc' };
    expect(parseMusicCatalog(catalog([track({ source: badSha })])).ok).toBe(false);
    expect(parseMusicCatalog(catalog([track({ moods: ['sad-trombone'] })])).ok).toBe(false);
  });

  it('rejects unknown keys, so a typo in the index cannot hide', () => {
    expect(parseMusicCatalog(catalog([track({ bmp: 120 })])).ok).toBe(false);
  });

  it('says MUSIC_INDEX_UNREADABLE for text that is not JSON', () => {
    const result = parseMusicCatalog('{ nope');
    expect(!result.ok && result.error).toMatchObject({ code: 'MUSIC_INDEX_UNREADABLE' });
  });
});

describe('finding a track', () => {
  const tracks = parsed([track(), track({ id: 'funky-house' })]);

  it('finds a track by id', () => {
    const found = findMusicTrack(tracks, 'funky-house');
    expect(found.ok && found.value.id).toBe('funky-house');
  });

  it('answers MUSIC_TRACK_NOT_FOUND with a did-you-mean and the known ids', () => {
    const missing = findMusicTrack(tracks, 'funky-hose');
    expect(!missing.ok && missing.error).toEqual({
      code: 'MUSIC_TRACK_NOT_FOUND',
      message: 'There is no music track "funky-hose". Did you mean "funky-house"?',
      hint: 'Known tracks: sunny-city, funky-house.',
    });
  });

  it('gives a track that is not installed its size and the exact install_assets call', () => {
    const sunny = findMusicTrack(tracks, 'sunny-city');
    if (!sunny.ok) throw new Error(sunny.error.message);
    const error = musicNotInstalled(sunny.value);
    expect(error.code).toBe('ASSET_NOT_INSTALLED');
    expect(error.message).toMatch(
      /^The music track "sunny-city" \(CC0-1\.0\) is not installed on this machine; [\d.]+ (KB|MB) to download\.$/,
    );
    expect(error.hint).toBe(
      'Tell the user the size, then call install_assets {"ids":["music:sunny-city"]} and try again.',
    );
  });
});
