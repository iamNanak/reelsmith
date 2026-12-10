import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BUNDLED_ASSETS_DIR,
  createFolderAssetLibrary,
} from '../../src/adapters/folder-asset-library.adapter.js';

const LUT_IDS = ['neutral', 'warm', 'contrast'];
const OLD_SOUND_IDS = ['whoosh', 'click', 'pop', 'ding'];
const CATEGORIES = ['whoosh', 'swoosh', 'impact', 'pop', 'riser', 'ui-click', 'tick', 'ding'];

interface SfxEntry {
  id: string;
  file: string;
  category: string;
  license: string;
  aliasOf?: string;
  source: { pageUrl: string; licenceUrl: string; upstreamSha256: string };
}

function readIndex(folder: string): unknown[] {
  const text = readFileSync(join(BUNDLED_ASSETS_DIR, folder, 'index.json'), 'utf8');
  return (JSON.parse(text) as { assets: unknown[] }).assets;
}

function cubeValues(path: string): { size: number; rows: number[][] } {
  const lines = readFileSync(path, 'utf8').split('\n');
  const size = Number(/^LUT_3D_SIZE (\d+)$/m.exec(lines.join('\n'))?.[1]);
  const rows = lines
    .filter((line) => /^[\d.]+ [\d.]+ [\d.]+$/.test(line))
    .map((line) => line.split(' ').map(Number));
  return { size, rows };
}

describe('bundled assets (CC0: generated LUTs, imported sounds)', () => {
  const library = createFolderAssetLibrary();

  it.each(LUT_IDS)('LUT %s is a complete .cube with values in [0, 1]', (id) => {
    const path = library.lutPath(id);
    expect(path.ok).toBe(true);
    if (!path.ok) return;
    expect(path.value).toBe(join(BUNDLED_ASSETS_DIR, 'luts', `${id}.cube`));
    const { size, rows } = cubeValues(path.value);
    expect(size).toBe(17);
    expect(rows).toHaveLength(size ** 3);
    expect(rows.flat().every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it('neutral is the identity (red fastest), warm lifts red and lowers blue at mid grey', () => {
    const at = (id: string, [r, g, b]: readonly [number, number, number]): number[] => {
      const path = library.lutPath(id);
      if (!path.ok) throw new Error(id);
      return cubeValues(path.value).rows[r + g * 17 + b * 289] ?? [];
    };
    expect(at('neutral', [4, 8, 12])).toEqual([0.25, 0.5, 0.75]);
    const [r, g, b] = at('warm', [8, 8, 8]);
    expect(r).toBeGreaterThan(0.52);
    expect(g).toBeCloseTo(0.508, 3);
    expect(b).toBeLessThan(0.47);
  });

  it.each(OLD_SOUND_IDS)('old sound id %s still resolves, to a real CC0 WAV', (id) => {
    const sound = library.sound(id);
    expect(sound.ok).toBe(true);
    if (!sound.ok) return;
    expect(readFileSync(sound.value.path).subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(sound.value.mixPeakDb).toBeLessThan(-3);
  });

  it('every LUT is generated here; every sound is CC0 with its source and proof', () => {
    const luts = readIndex('luts') as { license: string; source: string }[];
    for (const entry of luts) {
      expect(entry.license).toBe('CC0-1.0');
      expect(entry.source).toContain('scripts/generate-assets.ts');
    }
    for (const entry of readIndex('sfx') as SfxEntry[]) {
      expect(entry.license, entry.id).toBe('CC0-1.0');
      expect(entry.source.licenceUrl).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
      expect(entry.source.pageUrl).toMatch(/^https:\/\/(freesound\.org|kenney\.nl)\//);
      expect(entry.source.upstreamSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(CATEGORIES).toContain(entry.category);
    }
  });

  it('the sounds are 48 kHz mono 16-bit WAVs under 5 MB in all, each in PROVENANCE.md', () => {
    const entries = readIndex('sfx') as SfxEntry[];
    const files = [...new Set(entries.map((entry) => entry.file))];
    const bytes = files.map((file) => readFileSync(join(BUNDLED_ASSETS_DIR, 'sfx', file)));
    for (const wav of bytes) {
      expect([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)]).toEqual([
        1, 48_000, 16,
      ]);
    }
    expect(bytes.reduce((sum, wav) => sum + wav.length, 0)).toBeLessThan(5_000_000);
    const provenance = readFileSync(join(BUNDLED_ASSETS_DIR, 'sfx', 'PROVENANCE.md'), 'utf8');
    for (const entry of entries.filter((e) => e.aliasOf === undefined)) {
      expect(provenance).toMatch(new RegExp(`^\\| ${entry.id} +\\| ${entry.file} +\\|`, 'm'));
    }
  });

  it('an old id plays the same file as the kit sound it stands for', () => {
    for (const entry of (readIndex('sfx') as SfxEntry[]).filter((e) => e.aliasOf)) {
      const own = library.sound(entry.id);
      const target = library.sound(entry.aliasOf ?? '');
      expect(own.ok && target.ok && own.value.path === target.value.path, entry.id).toBe(true);
    }
  });

  it('answers unknown ids with typed errors, not exceptions', () => {
    const lut = library.lutPath('wram');
    expect(lut.ok ? undefined : lut.error).toMatchObject({ code: 'LUT_UNKNOWN' });
    expect(lut.ok ? '' : lut.error.message).toContain('Did you mean "warm"?');
    const sound = library.sound('boom');
    expect(sound.ok ? undefined : sound.error.code).toBe('SFX_UNKNOWN');
  });
});

describe('createFolderAssetLibrary on a broken folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reelsmith-assets-'));
  mkdirSync(join(dir, 'sfx'));
  writeFileSync(
    join(dir, 'sfx', 'index.json'),
    JSON.stringify({ version: 1, assets: [{ id: 'gone', file: 'gone.wav' }] }),
  );
  const library = createFolderAssetLibrary(dir);

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports a listed sound whose file is missing as SFX_MISSING', () => {
    const sound = library.sound('gone');
    expect(sound.ok ? undefined : sound.error.code).toBe('SFX_MISSING');
  });

  it('reports a missing index as ASSETS_UNREADABLE', () => {
    const lut = library.lutPath('warm');
    expect(lut.ok ? undefined : lut.error.code).toBe('ASSETS_UNREADABLE');
  });
});
