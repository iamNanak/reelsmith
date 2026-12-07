// Downloads models through the shared asset store (resumable, sha256-checked against
// MODEL_CATALOG). Usage: pnpm --filter @reelsmith/analyze models:fetch [--all | <id>…]
// With no ids it fetches the ONNX models (person masks, face track), as before; ids may be
// catalog ids (`whisper-base`) or asset ids (`model:whisper-base`). Saves into
// REELSMITH_MODELS_DIR, else the repo's gitignored models/ folder. Model files are never
// committed. The MCP server's install_assets tool does the same into the per-user folder.
import { join } from 'node:path';
import { createNodeAssetStore, formatBytes } from '@reelsmith/platform';
import { MODEL_CATALOG, type ModelEntry } from '../src/domain/model-catalog.js';
import { MODEL_KIND, modelAssetId, modelAssetManifest } from '../src/domain/model-assets.js';
import { findRepoRoot } from './repo-root.js';

const dir = process.env.REELSMITH_MODELS_DIR ?? join(findRepoRoot(), 'models');
const ONNX_KINDS: readonly ModelEntry['kind'][] = ['segmentation', 'face'];

function wantedIds(args: readonly string[]): string[] {
  if (args.includes('--all')) return MODEL_CATALOG.map((model) => modelAssetId(model.id));
  const named = args.filter((arg) => !arg.startsWith('--'));
  if (named.length > 0) return named.map((id) => (id.includes(':') ? id : modelAssetId(id)));
  return MODEL_CATALOG.filter((m) => ONNX_KINDS.includes(m.kind)).map((m) => modelAssetId(m.id));
}

const store = createNodeAssetStore({
  manifests: [modelAssetManifest()],
  dirs: { [MODEL_KIND]: dir },
});
const ids = wantedIds(process.argv.slice(2));
const result = await store.ensure(ids, {
  onProgress: (p) => {
    if (process.stdout.isTTY)
      process.stdout.write(`\r${p.stage} ${String(p.percent)}% ${p.note ?? ''}   `);
  },
});
if (!result.ok) {
  process.stderr.write(`\n${result.error.message}\n${result.error.hint ?? ''}\n`);
  process.exitCode = 1;
} else {
  const { installed, present, downloadedBytes } = result.value;
  for (const id of present) process.stdout.write(`ok        ${id} (already present)\n`);
  for (const id of installed) process.stdout.write(`\nfetched   ${id} → ${dir}\n`);
  process.stdout.write(`downloaded ${formatBytes(downloadedBytes)}\n`);
}
