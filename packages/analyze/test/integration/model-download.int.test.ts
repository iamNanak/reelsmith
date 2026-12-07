import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeAssetStore } from '@reelsmith/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFsModelStore } from '../../src/adapters/fs-model-store.adapter.js';
import { modelAssetManifest } from '../../src/domain/model-assets.js';
import { MODEL_CATALOG, SELFIE_SEGMENTATION_MODEL } from '../../src/domain/model-catalog.js';

/**
 * Opt-in, needs the network: REELSMITH_NETWORK_TESTS=1 pnpm test:integration. Downloads the
 * smallest catalog model (the selfie segmenter, 462 KB) from its pinned Hugging Face URL
 * through the shared asset store, then checks analyze's own model store accepts the file.
 */
const NETWORK = process.env.REELSMITH_NETWORK_TESTS === '1';
let dir = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'reelsmith-models-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe.skipIf(!NETWORK)('model download through the asset store', () => {
  it('fetches one model, sha256-checked, where analyze finds it', async () => {
    const store = createNodeAssetStore({
      manifests: [modelAssetManifest()],
      dirs: { model: dir },
    });
    const id = `model:${SELFIE_SEGMENTATION_MODEL}`;
    const done = await store.ensure([id]);
    expect(done.ok && done.value.installed).toEqual([id]);
    const model = MODEL_CATALOG.find((entry) => entry.id === SELFIE_SEGMENTATION_MODEL);
    const path = join(dir, model?.file ?? '');
    expect((await stat(path)).size).toBe(model?.sizeBytes);
    const found = await createFsModelStore({ dirs: [dir] }).locate(SELFIE_SEGMENTATION_MODEL);
    expect(found.ok && found.value).toBe(path);
    const listed = await store.list('model');
    expect(listed.find((asset) => asset.id === id)?.state).toBe('installed');
  });
});
