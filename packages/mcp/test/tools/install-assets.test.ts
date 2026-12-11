import { afterEach, describe, expect, it } from 'vitest';
import {
  createMemoryAssetInstaller,
  fakeAssets,
} from '../../src/adapters/fakes/fake-asset-installer.adapter.js';
import type { AssetStatus } from '../../src/ports/asset-installer.port.js';
import { startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function harness(stepMs = 0): Promise<Harness> {
  h = await startHarness({
    overrides: { installer: createMemoryAssetInstaller(fakeAssets(), stepMs) },
  });
  return h;
}

describe('install_assets description', () => {
  it('describes fonts, models, music and emoji', async () => {
    const t = await harness();
    const tool = (await t.client.listTools()).tools.find((x) => x.name === 'install_assets');
    expect(tool?.description).toMatch(/music:<id>/u);
    expect(tool?.description).toMatch(/kind "music", all: true/u);
    expect(tool?.description).toMatch(/emoji/u);
    expect(tool?.title).toBe('Download fonts, models, music and emoji');
  });
});

describe('list_assets downloads', () => {
  it('shows fonts and models as bundled, installed or available, with size and licence', async () => {
    const t = await harness();
    const listed = await t.call('list_assets', {});
    expect(listed.text).toContain('optional downloads, each from its upstream source:');
    expect(listed.text).toContain(
      'font downloads (install_assets ids): font:inter (inter, OFL-1.1, bundled)',
    );
    expect(listed.text).toContain('font:mukta (mukta, OFL-1.1, available, 1.2 MB)');
    expect(listed.text).toContain('model:whisper-base (whisper-base, MIT, available, 148 MB)');
    expect(listed.text).toContain(
      'model:blazeface-short-range (blazeface-short-range, MIT, installed)',
    );
    const downloads = listed.structured['downloads'] as AssetStatus[];
    expect(downloads.map((a) => `${a.id}=${a.state}`)).toContain('font:mukta=available');
  });
});

describe('install_assets', () => {
  it('downloads as a job with the size up front, then reports it installed', async () => {
    const t = await harness();
    const result = await t.call('install_assets', { ids: ['font:mukta'] });
    expect(result.isError).toBe(false);
    expect(result.text).toContain(
      'downloading font:mukta (OFL-1.1): 1.2 MB from their upstream sources',
    );
    expect(result.text).toMatch(/jobId: ij-/);
    const done = await untilDone(t, result.structured['jobId']);
    expect(done.structured['installed']).toEqual(['font:mukta']);
    expect(done.text).toContain('installed: font:mukta (1.2 MB downloaded, sha256-checked)');
    const listed = await t.call('list_assets', {});
    expect(listed.text).toContain('font:mukta (mukta, OFL-1.1, installed)');
    const again = await t.call('install_assets', { ids: ['font:mukta', 'font:inter'] });
    expect(again.text).toBe('already installed: font:mukta, font:inter');
  });

  it('sends progress while it downloads, when the host asks for it', async () => {
    const t = await harness(5);
    const seen: number[] = [];
    const result = await t.call(
      'install_assets',
      { ids: ['model:whisper-base'] },
      { onprogress: (p) => seen.push(p.progress) },
    );
    const done = await untilDone(t, result.structured['jobId']);
    expect(done.structured['state']).toBe('succeeded');
    expect(seen.length).toBeGreaterThan(0);
  });

  it('installs every asset of a kind only with all: true', async () => {
    const t = await harness();
    const kindOnly = await t.call('install_assets', { kind: 'font' });
    expect(kindOnly.isError).toBe(true);
    expect(kindOnly.text).toContain('ASSET_SELECTION');
    const fonts = await t.call('install_assets', { kind: 'font', all: true });
    const done = await untilDone(t, fonts.structured['jobId']);
    expect(done.structured['installed']).toEqual(['font:mukta']);
  });

  it('answers an unknown id with a did-you-mean', async () => {
    const t = await harness();
    const result = await t.call('install_assets', { ids: ['font:mukt'] });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('ASSET_UNKNOWN');
    expect(result.text).toContain('font:mukta');
  });
});

describe('music through install_assets', () => {
  it('plan_edit warns with the size and exact call; once installed the warning is gone', async () => {
    const t = await harness();
    const clipPath = await t.clip('take1.mov');
    const analysisId = String((await t.call('analyze', { clipPath })).structured['analysisId']);
    const plan = t.plan(clipPath, analysisId, {
      audio: { music: { id: 'music-1', trackId: 'trailer-01' } },
    });
    const before = await t.call('plan_edit', { plan });
    expect(before.text).toContain('(4.0 MB to download)');
    expect(before.text).toContain('install_assets {"ids":["music:trailer-01"]}');
    const listed = await t.call('list_assets', {});
    expect(listed.text).toContain('trailer-01 (Big trailer (fake)');
    expect(listed.text).not.toContain('music downloads');
    const installing = await t.call('install_assets', { ids: ['music:trailer-01'] });
    expect(installing.text).toContain('downloading music:trailer-01 (CC0-1.0): 4.0 MB');
    await untilDone(t, installing.structured['jobId']);
    const after = await t.call('plan_edit', { plan });
    expect(after.isError).toBe(false);
    expect(after.text).not.toContain('ASSET_NOT_INSTALLED');
  });
});
