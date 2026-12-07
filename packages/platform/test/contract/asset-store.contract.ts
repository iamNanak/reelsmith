import { describe, expect, it } from 'vitest';
import type { AssetEntry, AssetStore } from '@reelsmith/platform';

/**
 * What every AssetStore does, whatever moves the bytes: list states and sizes, install on
 * ensure, refuse unknown ids with a did-you-mean, and name the exact install call for an asset
 * that is not there yet. `make` gets entries whose URLs serve the right bytes.
 */
export interface AssetStoreFixture {
  readonly store: AssetStore;
  /** `font:alpha` (one file) and `model:beta` (one file), both servable. */
  readonly entries: readonly AssetEntry[];
}

type Make = () => Promise<AssetStoreFixture>;

export function assetStoreContract(name: string, make: Make): void {
  describe(`AssetStore contract: ${name}`, () => {
    listing(make);
    installing(make);
  });
}

function listing(make: Make): void {
  it('lists every asset as available with its size and licence', async () => {
    const { store, entries } = await make();
    const listed = await store.list();
    expect(listed.map((a) => a.id).sort()).toEqual(entries.map((e) => e.id).sort());
    const alpha = listed.find((a) => a.id === 'font:alpha');
    expect(alpha).toMatchObject({ kind: 'font', state: 'available', licence: 'OFL-1.1' });
    expect(alpha?.downloadBytes).toBeGreaterThan(0);
    expect((await store.list('model')).map((a) => a.id)).toEqual(['model:beta']);
  });

  it('names the install call for an asset that is not installed', async () => {
    const { store } = await make();
    const path = await store.path('font:alpha');
    expect(path.ok).toBe(false);
    expect(!path.ok && path.error.code).toBe('ASSET_NOT_INSTALLED');
    expect(!path.ok && path.error.hint).toContain('install_assets {"ids":["font:alpha"]}');
    expect(!path.ok && path.error.message).toMatch(/\d+ KB to download/);
  });
}

function installing(make: Make): void {
  it('installs on ensure, then reports it installed with a path', async () => {
    const { store } = await make();
    const first = await store.ensure(['font:alpha']);
    expect(first).toMatchObject({ ok: true, value: { installed: ['font:alpha'], present: [] } });
    const again = await store.ensure(['font:alpha']);
    expect(again).toMatchObject({ ok: true, value: { installed: [], present: ['font:alpha'] } });
    expect((await store.list('font'))[0]?.state).toBe('installed');
    expect((await store.list('font'))[0]?.downloadBytes).toBe(0);
    expect((await store.path('font:alpha')).ok).toBe(true);
  });

  it('refuses an unknown id with a did-you-mean and installs nothing', async () => {
    const { store } = await make();
    const result = await store.ensure(['font:alpah', 'model:beta']);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'ASSET_UNKNOWN', hint: 'Did you mean `font:alpha`?' },
    });
    expect((await store.list('model'))[0]?.state).toBe('available');
  });

  it('reports download progress up to the end', async () => {
    const { store } = await make();
    const seen: number[] = [];
    await store.ensure(['model:beta'], { onProgress: (p) => seen.push(p.percent) });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });
}
