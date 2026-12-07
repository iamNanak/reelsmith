import { describe, expect, it } from 'vitest';
import { installCall, notInstalled, unknownAsset } from './asset-errors.js';
import {
  checkManifest,
  downloadBytes,
  formatBytes,
  installedBytes,
  type AssetEntry,
  type AssetFile,
  type AssetManifest,
} from './asset-manifest.js';

const SHA = 'a'.repeat(64);
const file = (path: string, size: number, extra: Partial<AssetFile> = {}): AssetFile => ({
  path,
  url: `https://example.org/${path}`,
  sha256: SHA,
  size,
  ...extra,
});
const entry = (id: string, files: AssetFile[], extra: Partial<AssetEntry> = {}): AssetEntry => ({
  id,
  kind: 'font',
  title: id,
  licence: 'OFL-1.1',
  sourcePage: 'https://example.org',
  files,
  ...extra,
});
const manifest = (entries: AssetEntry[]): AssetManifest => ({
  kind: 'font',
  dir: 'fonts',
  entries,
});

describe('checkManifest', () => {
  it('accepts a well-formed manifest', () => {
    const good = manifest([entry('font:anton', [file('anton/Anton.ttf', 10)])]);
    expect(checkManifest(good).ok).toBe(true);
  });

  it.each([
    ['an id without the kind prefix', entry('anton', [file('a.ttf', 1)]), /font:<name>/],
    ['an id of another kind', entry('model:x', [file('a.ttf', 1)]), /font:<name>/],
    ['no files', entry('font:x', []), /no files/],
    ['a parent-folder path', entry('font:x', [file('../a.ttf', 1)]), /unsafe path/],
    ['an absolute path', entry('font:x', [file('/etc/a.ttf', 1)]), /unsafe path/],
    ['a Windows path', entry('font:x', [file('a\\b.ttf', 1)]), /unsafe path/],
    ['a bad sha256', entry('font:x', [file('a.ttf', 1, { sha256: 'xyz' })]), /bad sha256/],
    ['a zero size', entry('font:x', [file('a.ttf', 0)]), /bad size/],
    ['a non-HTTP URL', entry('font:x', [file('a.ttf', 1, { url: 'file:///a' })]), /non-HTTP/],
    [
      'a bundled entry with no folder',
      entry('font:x', [file('a.ttf', 1)], { bundled: true }),
      /bundledDir/,
    ],
  ])('refuses %s', (_name, bad, message) => {
    const result = checkManifest(manifest([bad]));
    expect(result).toMatchObject({ ok: false, error: { code: 'ASSET_MANIFEST_INVALID' } });
    expect(!result.ok && result.error.message).toMatch(message);
  });

  it('refuses a duplicate id', () => {
    const twice = entry('font:x', [file('a.ttf', 1)]);
    expect(checkManifest(manifest([twice, twice])).ok).toBe(false);
  });
});

describe('sizes', () => {
  const archive = { entry: 'extras/a.ttf', sha256: 'b'.repeat(64), size: 1_000 };
  const zipped = entry('font:inter', [
    file('inter/a.ttf', 300, { archive }),
    file('inter/b.ttf', 400, { archive }),
    file('inter/OFL.txt', 5),
  ]);

  it('counts installed bytes per file and a shared zip once for the download', () => {
    expect(installedBytes(zipped)).toBe(705);
    expect(downloadBytes(zipped)).toBe(1_005);
  });

  it('formats sizes the way downloads are usually shown', () => {
    expect(formatBytes(400)).toBe('1 KB');
    expect(formatBytes(84_000)).toBe('84 KB');
    expect(formatBytes(1_648_000)).toBe('1.6 MB');
    expect(formatBytes(487_601_967)).toBe('488 MB');
  });
});

describe('asset errors', () => {
  it('names the exact install call and the download size', () => {
    expect(installCall(['font:anton', 'model:whisper-base'])).toBe(
      'install_assets {"ids":["font:anton","model:whisper-base"]}',
    );
    const error = notInstalled([entry('font:anton', [file('anton/Anton.ttf', 176_000)])]);
    expect(error.code).toBe('ASSET_NOT_INSTALLED');
    expect(error.message).toBe('Not installed yet: font:anton (OFL-1.1); 176 KB to download.');
    expect(error.hint).toContain('install_assets {"ids":["font:anton"]}');
  });

  it('suggests the closest id', () => {
    expect(unknownAsset('font:antn', ['font:anton', 'font:inter']).hint).toBe(
      'Did you mean `font:anton`?',
    );
    expect(unknownAsset('zzz', ['font:anton']).hint).toMatch(/list_assets/);
  });
});
