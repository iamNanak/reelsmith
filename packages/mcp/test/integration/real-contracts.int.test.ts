/**
 * Every engine port's contract suite against the real adapters (ffmpeg, whisper, the Vision
 * helper, render). One short speech clip made with macOS `say` is analysed once and shared.
 * Skips on a machine without the engine (see realEngineMissing).
 */
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Analysis, EditPlan } from '@reelsmith/schema';
import { afterAll, describe, vi } from 'vitest';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import type { EngineAdapters } from '../../src/container-real.js';
import { clipAnalyzerContract } from '../contract/clip-analyzer.contract.js';
import { draftRendererContract } from '../contract/draft-renderer.contract.js';
import { frameGrabberContract } from '../contract/frame-grabber.contract.js';
import { reelRendererContract } from '../contract/reel-renderer.contract.js';
import { shotScannerContract } from '../contract/shot-scanner.contract.js';
import { slotValidatorContract } from '../contract/slot-validator.contract.js';
import { styleCatalogContract } from '../contract/style-catalog.contract.js';
import { styleLearnerContract } from '../contract/phase2-ports.contract.js';
import {
  FIXTURE_STYLE_ID,
  fixturePlan,
  makeSpeechClip,
  realEngineMissing,
  realTestEngine,
} from '../real-engine.js';

interface Shared {
  readonly dir: string;
  readonly clipPath: string;
  readonly engine: EngineAdapters;
  readonly analysis: Analysis;
  readonly plan: EditPlan;
}

let shared: Promise<Shared> | undefined;

/** Made once for all suites: the clip, the engine, and the clip's analysis. */
function setup(): Promise<Shared> {
  shared ??= (async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-real-contract-')));
    const clipPath = await makeSpeechClip(dir);
    const engine = await realTestEngine({ workDir: join(dir, '.work') });
    const analysed = await engine.analyzer.analyze({
      path: clipPath,
      workDir: join(dir, '.work'),
      language: 'en',
    });
    if (!analysed.ok) throw new Error(`${analysed.error.code}: ${analysed.error.message}`);
    const analysis = analysed.value;
    return { dir, clipPath, engine, analysis, plan: fixturePlan(analysis) };
  })();
  return shared;
}

const missing = realEngineMissing();
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS });

describe.skipIf(missing !== undefined)(`real engine contracts (${missing ?? 'ready'})`, () => {
  afterAll(async () => {
    if (shared !== undefined) {
      const { dir } = await shared;
      await rm(dir, { recursive: true, force: true });
    }
  });

  shotScannerContract('real (analyze scdet)', async () => {
    const { engine, clipPath, analysis } = await setup();
    const scanner = engine.shotScanner;
    if (scanner === undefined) throw new Error('the real engine has no shot scanner');
    return { scanner, clipPath, analysisId: analysis.id, durationMs: analysis.media.durationMs };
  });

  clipAnalyzerContract('real', async () => {
    const s = await setup();
    return { analyzer: s.engine.analyzer, clipPath: s.clipPath, workDir: join(s.dir, '.work') };
  });

  reelRendererContract('real', async () => {
    const s = await setup();
    return { renderer: s.engine.renderer, plan: s.plan, analysis: s.analysis, outDir: s.dir };
  });

  draftRendererContract('real', async () => {
    const s = await setup();
    const renderer = s.engine.draftRenderer;
    if (renderer === undefined) throw new Error('the real engine has no draft renderer');
    return { renderer, plan: s.plan, analysis: s.analysis, dir: s.dir };
  });

  frameGrabberContract('real', async () => {
    const s = await setup();
    return { grabber: s.engine.grabber, videoPath: s.clipPath };
  });

  slotValidatorContract('real', async () => {
    const s = await setup();
    return { validator: s.engine.validator, plan: s.plan, analysis: s.analysis };
  });

  styleCatalogContract('real', async () => {
    const s = await setup();
    return { styles: s.engine.styles, styleId: FIXTURE_STYLE_ID };
  });

  styleLearnerContract('real (clone)', async () => {
    const s = await setup();
    const more = await Promise.all(
      ['reel-b.mp4', 'reel-c.mp4'].map((name) => makeSpeechClip(s.dir, { name })),
    );
    return {
      learner: s.engine.learner,
      files: [s.clipPath, ...more],
      missing: join(s.dir, 'gone.mp4'),
    };
  });
});
