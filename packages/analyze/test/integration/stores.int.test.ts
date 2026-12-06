import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnalysisSchema } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createJsonAnalysisStore } from '../../src/adapters/fs-files.adapter.js';
import { createFsModelStore } from '../../src/adapters/fs-model-store.adapter.js';
import { MODEL_CATALOG } from '../../src/domain/model-catalog.js';
import { analysisStoreContract } from '../contract/support.contract.js';
import { model, modelsDir } from './env.js';

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'reelsmith-store-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const analysis = AnalysisSchema.parse({
  version: 1,
  id: 'an-int',
  createdAt: '2026-12-07T10:00:00Z',
  media: {
    path: '/clips/take1.mov',
    sha256: 'c'.repeat(64),
    sizeBytes: 10,
    durationMs: 3000,
    width: 1080,
    height: 1920,
    rotation: 0,
    fps: 30,
    frameRate: { num: 30, den: 1 },
    isVfr: false,
    hasAudio: true,
    colour: { transfer: 'sdr' },
  },
  transcript: { language: 'hi', model: 'whisper-base', words: [] },
  speech: [],
  suggestedCuts: [],
  stills: [],
  masks: { person: 'unavailable' },
});

describe('JSON AnalysisStore (real file system)', () => {
  analysisStoreContract(createJsonAnalysisStore, { dir: () => dir, analysis });

  it('reports a file that no longer matches the schema as ANALYSIS_CORRUPT', async () => {
    await writeFile(join(dir, 'an-bad.json'), '{"version": 1}');
    const loaded = await createJsonAnalysisStore().load({ id: 'an-bad', dir });
    expect(!loaded.ok && loaded.error.code).toBe('ANALYSIS_CORRUPT');
  });
});

const downloaded = MODEL_CATALOG.filter((entry) => model(entry.file) !== undefined);

describe.skipIf(downloaded.length === 0)('MODEL_CATALOG matches the downloaded files', () => {
  it.each(downloaded.map((entry) => entry.id))('%s passes size and sha256', async (id) => {
    const result = await createFsModelStore({ dirs: [modelsDir] }).locate(id);
    expect(result.ok).toBe(true);
  });
});
