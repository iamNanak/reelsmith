import { describe, expect, it } from 'vitest';
import { defaultAssetsDir, defaultModelsDir } from './asset-dirs.adapter.js';

describe('defaultAssetsDir', () => {
  it('macOS: ~/Library/Application Support/Reelsmith/assets', () => {
    expect(defaultAssetsDir({ platform: 'darwin', env: {}, home: '/Users/ana' })).toBe(
      '/Users/ana/Library/Application Support/Reelsmith/assets',
    );
  });

  it('Windows: %LOCALAPPDATA%\\Reelsmith\\assets, else under the home folder', () => {
    const env = { LOCALAPPDATA: 'D:\\Users\\ana\\AppData\\Local' };
    expect(defaultAssetsDir({ platform: 'win32', env, home: 'C:\\Users\\ana' })).toBe(
      'D:\\Users\\ana\\AppData\\Local\\Reelsmith\\assets',
    );
    expect(defaultAssetsDir({ platform: 'win32', env: {}, home: 'C:\\Users\\ana' })).toBe(
      'C:\\Users\\ana\\AppData\\Local\\Reelsmith\\assets',
    );
  });

  it('Linux: $XDG_DATA_HOME/reelsmith/assets, else ~/.local/share', () => {
    const env = { XDG_DATA_HOME: '/data' };
    expect(defaultAssetsDir({ platform: 'linux', env, home: '/home/ana' })).toBe(
      '/data/reelsmith/assets',
    );
    expect(defaultAssetsDir({ platform: 'linux', env: {}, home: '/home/ana' })).toBe(
      '/home/ana/.local/share/reelsmith/assets',
    );
  });

  it('REELSMITH_ASSETS_DIR wins on every OS; blank values are ignored', () => {
    const env = { REELSMITH_ASSETS_DIR: '/mnt/assets' };
    expect(defaultAssetsDir({ platform: 'win32', env, home: 'C:\\Users\\ana' })).toBe(
      '/mnt/assets',
    );
    const blank = { REELSMITH_ASSETS_DIR: ' ', XDG_DATA_HOME: '' };
    expect(defaultAssetsDir({ platform: 'linux', env: blank, home: '/h' })).toBe(
      '/h/.local/share/reelsmith/assets',
    );
  });
});

describe('defaultModelsDir', () => {
  it('keeps REELSMITH_MODELS_DIR, else <assets>/models', () => {
    const env = { REELSMITH_MODELS_DIR: '/m' };
    expect(defaultModelsDir({ platform: 'darwin', env })).toBe('/m');
    expect(defaultModelsDir({ platform: 'win32', env: {}, home: 'C:\\Users\\ana' })).toBe(
      'C:\\Users\\ana\\AppData\\Local\\Reelsmith\\assets\\models',
    );
    expect(defaultModelsDir({ platform: 'darwin', env: {}, home: '/Users/ana' })).toBe(
      '/Users/ana/Library/Application Support/Reelsmith/assets/models',
    );
  });
});
