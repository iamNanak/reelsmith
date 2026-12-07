import { checkManifest } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { modelAssetManifest, modelSourcePage } from './model-assets.js';
import { MODEL_CATALOG } from './model-catalog.js';

describe('modelAssetManifest', () => {
  const manifest = modelAssetManifest();

  it('registers every catalog model (whisper, VAD, ONNX) as a model asset', () => {
    expect(checkManifest(manifest).ok).toBe(true);
    expect(manifest.entries.map((entry) => entry.id)).toEqual(
      MODEL_CATALOG.map((model) => `model:${model.id}`),
    );
  });

  it('keeps the pinned URL, sha256, size and licence, saved flat in the models folder', () => {
    const base = manifest.entries.find((entry) => entry.id === 'model:whisper-base');
    expect(base).toMatchObject({
      kind: 'model',
      licence: 'MIT',
      sourcePage: 'https://huggingface.co/ggerganov/whisper.cpp',
      title: 'whisper-base (speech to text)',
      files: [
        {
          path: 'ggml-base.bin',
          size: 147_951_465,
          sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
        },
      ],
    });
  });

  it('points an ONNX model at its Hugging Face repository page', () => {
    const url =
      'https://huggingface.co/unity/inference-engine-blaze-face/resolve/6b3dcfd/models/x.onnx';
    expect(modelSourcePage(url)).toBe('https://huggingface.co/unity/inference-engine-blaze-face');
  });
});
