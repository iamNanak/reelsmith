/**
 * Every engine port's contract suite against the fake adapters (fast, no binaries). The same
 * suites run against the real adapters in test/integration/real-contracts.int.test.ts.
 */
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeClipAnalyzer } from '../../src/adapters/fakes/fake-clip-analyzer.adapter.js';
import {
  createFakeFrameGrabber,
  createFakeSlotValidator,
  createFakeStyleCatalog,
} from '../../src/adapters/fakes/fake-engine.adapter.js';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';
import { clipAnalyzerContract } from './clip-analyzer.contract.js';
import { frameGrabberContract } from './frame-grabber.contract.js';
import { reelRendererContract } from './reel-renderer.contract.js';
import { slotValidatorContract } from './slot-validator.contract.js';
import { styleCatalogContract } from './style-catalog.contract.js';

const clock = createSystemClock();
const EXAMPLE_PATH = new URL('../../../../docs/examples/billboard-analysis.json', import.meta.url)
  .pathname;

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
