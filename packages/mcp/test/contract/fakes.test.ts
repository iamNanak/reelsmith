/**
 * Every engine port's contract suite against the fake adapters (fast, no binaries). The same
 * suites run against the real adapters in test/integration/real-contracts.int.test.ts.
 */
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED_ASSETS_DIR } from '@reelsmith/encode';
import { createRenderer } from '@reelsmith/render';
import { createFakeClipAnalyzer } from '../../src/adapters/fakes/fake-clip-analyzer.adapter.js';
import {
  createFakeAssetCatalog,
  createFakeFrameGrabber,
  createFakeSlotValidator,
  createFakeStyleCatalog,
} from '../../src/adapters/fakes/fake-engine.adapter.js';
import { createFakeDraftRenderer } from '../../src/adapters/fakes/fake-draft-renderer.adapter.js';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createFakeShotScanner } from '../../src/adapters/fakes/fake-shot-scanner.adapter.js';
import { createFakeVideoFetcher } from '../../src/adapters/fakes/fake-video-fetcher.adapter.js';
import { createFakeStyleLearner } from '../../src/adapters/fakes/fake-style-learner.adapter.js';
import { createFolderAssetCatalog } from '../../src/adapters/real/folder-asset-catalog.adapter.js';
import { createVizVisualCatalog } from '../../src/adapters/viz-visual-catalog.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';
import { clipAnalyzerContract } from './clip-analyzer.contract.js';
import { draftRendererContract } from './draft-renderer.contract.js';
import { frameGrabberContract } from './frame-grabber.contract.js';
import {
  assetCatalogContract,
  styleLearnerContract,
  visualCatalogContract,
} from './phase2-ports.contract.js';
import { reelRendererContract } from './reel-renderer.contract.js';
import { shotScannerContract } from './shot-scanner.contract.js';
import { slotValidatorContract } from './slot-validator.contract.js';
import { styleCatalogContract } from './style-catalog.contract.js';
import { videoFetcherContract } from './video-fetcher.contract.js';

const clock = createSystemClock();
const stylesDir = fileURLToPath(new URL('../../../../styles/', import.meta.url));
const FIXTURE_STYLES_DIR = fileURLToPath(
  new URL('../../../render/test/fixtures/static-style/', import.meta.url),
);
const EXAMPLE_PATH = fileURLToPath(
  new URL('../../../../docs/examples/billboard-analysis.json', import.meta.url),
);

/** A temp folder holding a stand-in clip file; the fakes never decode it. */
async function clipDir(): Promise<{ dir: string; clipPath: string }> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-contract-')));
  const clipPath = join(dir, 'take1.mov');
  await writeFile(clipPath, 'fake clip bytes');
  return { dir, clipPath };
}

/** The example plan and analysis, pointed at a clip file that exists. */
async function examples() {
  const { dir, clipPath } = await clipDir();
  const base = exampleAnalysis();
  const analysis = { ...base, media: { ...base.media, path: clipPath } };
  const plan = examplePlan({
    source: { kind: 'clip', path: clipPath, analysisId: analysis.id },
  });
  return { dir, clipPath, analysis, plan };
}

clipAnalyzerContract('fake', async () => {
  const { dir, clipPath } = await clipDir();
  const analyzer = createFakeClipAnalyzer({
    examplePath: EXAMPLE_PATH,
    files: createNodeFileInspector(),
    clock,
  });
  return { analyzer, clipPath, workDir: dir };
});

reelRendererContract('fake', async () => {
  const { dir, analysis, plan } = await examples();
  return { renderer: createFakeReelRenderer({ clock }), plan, analysis, outDir: dir };
});

draftRendererContract('fake', async () => {
  const { dir, analysis, plan } = await examples();
  return { renderer: createFakeDraftRenderer(), plan, analysis, dir };
});

frameGrabberContract('fake', async () => {
  const { clipPath } = await clipDir();
  return { grabber: createFakeFrameGrabber(), videoPath: clipPath };
});

slotValidatorContract('fake', async () => {
  const { analysis, plan } = await examples();
  return { validator: createFakeSlotValidator(), plan, analysis };
});

styleCatalogContract('fake', () =>
  Promise.resolve({ styles: createFakeStyleCatalog(), styleId: 'billboard' }),
);

videoFetcherContract('fake', () =>
  Promise.resolve({
    fetcher: createFakeVideoFetcher(),
    url: 'https://www.youtube.com/watch?v=dY7Gt90_O98',
    videoId: 'dY7Gt90_O98',
  }),
);

assetCatalogContract('fake', createFakeAssetCatalog);
// The folder catalog only reads two JSON files, so the real one runs here too.
assetCatalogContract('folder (bundled encode assets)', () =>
  createFolderAssetCatalog(BUNDLED_ASSETS_DIR),
);
visualCatalogContract('viz (default caption band, fake mode)', {
  make: () => createVizVisualCatalog(),
  styleId: 'billboard',
});
// Real mode's catalog: render reads the style's captions.json. Pure enough to run here.
visualCatalogContract('viz + render caption band (styles/mural)', {
  make: () => createVizVisualCatalog({ captionBox: createRenderer({ stylesDir }).captionBox }),
  styleId: 'mural',
});
// Render's fixture styles: presets-fixture has a two-line default and a one-line preset.
visualCatalogContract('viz + render caption band (render fixture styles)', {
  make: () =>
    createVizVisualCatalog({
      captionBox: createRenderer({ stylesDir: FIXTURE_STYLES_DIR }).captionBox,
    }),
  styleId: 'presets-fixture',
  presets: { styleId: 'presets-fixture', oneLine: 'one-line' },
});

styleLearnerContract('fake', async () => {
  const { dir, clipPath } = await clipDir();
  const files = await Promise.all(
    ['a.mp4', 'b.mp4'].map(async (name) => {
      const path = join(dir, name);
      await writeFile(path, 'fake reel bytes');
      return path;
    }),
  );
  return {
    learner: createFakeStyleLearner(),
    files: [clipPath, ...files],
    missing: join(dir, 'gone.mp4'),
  };
});

shotScannerContract('fake', () =>
  Promise.resolve({
    scanner: createFakeShotScanner(),
    clipPath: '/clips/talk.mov',
    analysisId: 'an-1',
    durationMs: 65_000,
  }),
);
