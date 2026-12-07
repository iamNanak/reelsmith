import { describe, expect, it } from 'vitest';
import { assetMissing, findAsset, parseAssetIndex } from './asset-index.js';

const INDEX = JSON.stringify({
  version: 1,
  assets: [
    { id: 'warm', file: 'warm.cube', title: 'Mild warm', license: 'CC0-1.0' },
    { id: 'neutral', file: 'neutral.cube' },
  ],
});

describe('parseAssetIndex', () => {
  it('maps ids to plain file names', () => {
    const index = parseAssetIndex('lut', INDEX);
    expect(index.ok && [...index.value.values()]).toEqual([
      { id: 'warm', file: 'warm.cube' },
      { id: 'neutral', file: 'neutral.cube' },
    ]);
  });

  it.each([
    ['not json', '{'],
    ['no list', '{"version":1}'],
    ['null', 'null'],
    ['no id', '{"assets":[{"file":"a.cube"}]}'],
    ['a path, not a file name', '{"assets":[{"id":"x","file":"../secret.cube"}]}'],
    ['a sub-folder', '{"assets":[{"id":"x","file":"a/b.wav"}]}'],
  ])('rejects %s with ASSETS_UNREADABLE', (_, text) => {
    const index = parseAssetIndex('sfx', text);
    expect(index.ok ? undefined : index.error.code).toBe('ASSETS_UNREADABLE');
    expect(index.ok ? '' : index.error.message).toContain('sfx/index.json');
  });
});

describe('findAsset', () => {
  const parsed = parseAssetIndex('lut', INDEX);
  if (!parsed.ok) throw new Error('fixture');
  const index = parsed.value;

  it('finds a known id', () => {
    expect(findAsset(index, { kind: 'lut', id: 'warm' })).toEqual({
      ok: true,
      value: { id: 'warm', file: 'warm.cube' },
    });
  });

  it('answers LUT_UNKNOWN with a did-you-mean and the known ids', () => {
    const result = findAsset(index, { kind: 'lut', id: 'wrm' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('LUT_UNKNOWN');
    expect(result.error.message).toBe('There is no colour look (LUT) "wrm". Did you mean "warm"?');
    expect(result.error.hint).toBe('Known ids: warm, neutral.');
  });

  it('answers SFX_UNKNOWN for sounds, without a guess when nothing is close', () => {
    const result = findAsset(index, { kind: 'sfx', id: 'thunderclap' });
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'SFX_UNKNOWN',
      message: 'There is no sound effect "thunderclap".',
    });
  });

  it('names a listed-but-missing file by kind', () => {
    expect(assetMissing({ kind: 'sfx', id: 'whoosh' }).code).toBe('SFX_MISSING');
    expect(assetMissing({ kind: 'lut', id: 'warm' }).code).toBe('LUT_MISSING');
  });
});
