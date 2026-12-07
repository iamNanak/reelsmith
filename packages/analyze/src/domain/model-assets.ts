import type { AssetEntry, AssetManifest } from '@reelsmith/platform';
import { MODEL_CATALOG, type ModelEntry } from './model-catalog.js';

/**
 * MODEL_CATALOG as an asset kind for the shared asset store: every model downloads on demand
 * from its pinned Hugging Face URL into the models folder (flat, as analyze looks for it).
 * Asset ids are `model:<catalog id>`, e.g. `model:whisper-base`.
 */
export const MODEL_KIND = 'model';

const PURPOSE: Readonly<Record<ModelEntry['kind'], string>> = {
  whisper: 'speech to text',
  vad: 'speech detection',
  segmentation: 'person masks',
  face: 'face track',
};

/** `https://huggingface.co/<org>/<repo>/resolve/…` → the repository page. */
export function modelSourcePage(url: string): string {
  const match = /^(https:\/\/huggingface\.co\/[^/]+\/[^/]+)\//.exec(url);
  return match?.[1] ?? url;
}

export function modelAssetId(id: string): string {
  return `${MODEL_KIND}:${id}`;
}

function toAsset(model: ModelEntry): AssetEntry {
  return {
    id: modelAssetId(model.id),
    kind: MODEL_KIND,
    title: `${model.id} (${PURPOSE[model.kind]})`,
    licence: model.license,
    sourcePage: modelSourcePage(model.url),
    files: [{ path: model.file, url: model.url, sha256: model.sha256, size: model.sizeBytes }],
  };
}

export function modelAssetManifest(catalog: readonly ModelEntry[] = MODEL_CATALOG): AssetManifest {
  return { kind: MODEL_KIND, dir: 'models', entries: catalog.map(toAsset) };
}
