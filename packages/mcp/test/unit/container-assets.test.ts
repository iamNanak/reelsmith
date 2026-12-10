import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assetDirsFor,
  createBrollFor,
  createRealAssetInstaller,
} from '../../src/container-assets.js';

describe('real asset store wiring', () => {
  it('puts fonts under the assets folder and models where analyze looks', () => {
    const dirs = assetDirsFor({ REELSMITH_ASSETS_DIR: '/a' }, '/home/u');
    expect(dirs).toEqual({
      root: '/a',
      fonts: join('/a', 'fonts'),
      models: join('/a', 'models'),
      music: join('/a', 'music'),
      emoji: join('/a', 'emoji'),
    });
    const models = assetDirsFor({ REELSMITH_ASSETS_DIR: '/a', REELSMITH_MODELS_DIR: '/m' }, '/h');
    expect(models.models).toBe('/m');
  });

  it('lists the font library and the model catalog without downloading anything', async () => {
    const root = await mkdtemp(join(tmpdir(), 'reelsmith-assets-'));
    try {
      const installer = createRealAssetInstaller(
        assetDirsFor({ REELSMITH_ASSETS_DIR: root }, root),
      );
      const listed = await installer.list();
      const state = (id: string) => listed.find((asset) => asset.id === id)?.state;
      expect(state('font:inter')).toBe('bundled');
      expect(state('font:mukta')).toBe('available');
      expect(state('model:whisper-base')).toBe('available');
      expect(state('music:sunny-city')).toBe('available');
      expect(state('emoji:noto')).toBe('available');
      expect(listed.filter((asset) => asset.kind === 'music').length).toBeGreaterThanOrEqual(15);
      expect(listed.filter((asset) => asset.kind === 'font')).toHaveLength(36);
      const unknown = await installer.ensure(['font:nope']);
      expect(!unknown.ok && unknown.error.code).toBe('ASSET_UNKNOWN');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('B-roll wiring', () => {
  const at = { env: { REELSMITH_ASSETS_DIR: '/nowhere' }, homeDir: '/h' };

  it('uses fakes in fake mode and refuses web pictures when they are switched off', async () => {
    const fake = createBrollFor({ ...at, real: false, config: { brollDir: '/b', brollWeb: true } });
    expect((await fake.fetch('openverse:fake-cinema-1', {})).ok).toBe(true);
    const off = createBrollFor({
      ...at,
      real: true,
      config: { brollDir: '/no/b-roll', brollWeb: false },
    });
    const refused = await off.fetch('openverse:11111111-0000-4000-8000-000000000000', {});
    expect(!refused.ok && refused.error.hint).toContain('REELSMITH_BROLL_WEB=0');
    expect(await off.search('cinema', { limit: 3 })).toEqual({ ok: true, value: [] });
  });
});
