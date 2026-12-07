import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createOnnxModelLoader } from '../../src/adapters/onnx-runtime.adapter.js';
import { model } from '../integration/env.js';

const dir = mkdtempSync(join(tmpdir(), 'rs-ort-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('createOnnxModelLoader', () => {
  it('answers TOOL_MISSING with a hint when the runtime cannot be loaded', async () => {
    const loader = createOnnxModelLoader(() => Promise.reject(new Error('dlopen failed')));
    const loaded = await loader.load('/models/any.onnx');
    expect(!loaded.ok && loaded.error.code).toBe('TOOL_MISSING');
    expect(!loaded.ok && loaded.error.message).toContain('dlopen failed');
    expect(!loaded.ok && loaded.error.hint).toBeDefined();
  });

  it('answers MODEL_MISSING for a file that is not an ONNX model', async () => {
    const path = join(dir, 'broken.onnx');
    writeFileSync(path, 'not a model');
    const loaded = await createOnnxModelLoader().load(path);
    expect(!loaded.ok && loaded.error.code).toBe('MODEL_MISSING');
  });

  const selfie = model('mediapipe-selfie-segmentation.onnx');
  it.skipIf(selfie === undefined)('runs the selfie model and returns its alphas', async () => {
    const loaded = await createOnnxModelLoader().load(selfie ?? '');
    if (!loaded.ok) throw new Error(loaded.error.message);
    const data = new Float32Array(3 * 256 * 256).fill(0.5);
    const out = await loaded.value.run({ pixel_values: { data, dims: [1, 3, 256, 256] } });
    await loaded.value.release();
    expect(out.ok && out.value.alphas?.length).toBe(256 * 256);
  });

  it.skipIf(selfie === undefined)(
    'answers MODEL_FAILED for an input of the wrong shape',
    async () => {
      const loaded = await createOnnxModelLoader().load(selfie ?? '');
      if (!loaded.ok) throw new Error(loaded.error.message);
      const out = await loaded.value.run({ wrong: { data: new Float32Array(3), dims: [3] } });
      await loaded.value.release();
      expect(!out.ok && out.error.code).toBe('MODEL_FAILED');
    },
  );
});
