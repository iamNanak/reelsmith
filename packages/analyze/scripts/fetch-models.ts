// Downloads the ONNX models (person masks, face track) and checks each sha256 against
// MODEL_CATALOG. Usage: pnpm --filter @reelsmith/analyze models:fetch
// Saves into REELSMITH_MODELS_DIR, else the repo's gitignored models/ folder. Model files are
// never committed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_CATALOG, type ModelEntry } from '../src/domain/model-catalog.js';
import { findRepoRoot } from './repo-root.js';

const REPO = findRepoRoot();
const dir = process.env.REELSMITH_MODELS_DIR ?? join(REPO, 'models');
const ONNX_KINDS: readonly ModelEntry['kind'][] = ['segmentation', 'face'];

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function fetchModel(entry: ModelEntry): Promise<string> {
  const target = join(dir, entry.file);
  if (existsSync(target) && sha256(readFileSync(target)) === entry.sha256) {
    return `ok        ${entry.id} (already present)`;
  }
  const response = await fetch(entry.url);
  if (!response.ok)
    throw new Error(`${entry.id}: download failed with HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256(bytes) !== entry.sha256)
    throw new Error(`${entry.id}: sha256 does not match; not saved`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${target}.part`, bytes);
  renameSync(`${target}.part`, target);
  return `fetched   ${entry.id} (${entry.license}) → ${target}`;
}

for (const entry of MODEL_CATALOG.filter((model) => ONNX_KINDS.includes(model.kind))) {
  process.stdout.write(`${await fetchModel(entry)}\n`);
}
