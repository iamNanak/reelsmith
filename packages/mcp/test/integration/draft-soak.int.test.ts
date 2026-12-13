/**
 * QA C2: after about a minute of drafts the engine stopped drawing ("CanvasKit could not make a
 * raster surface"): every draft leaked its full-size surface into a heap that never shrinks.
 * Forty real draft windows on one process, a third cancelled mid-draw and a third cancelled
 * during set-up (as a replaced draft is), must leave the CanvasKit heap flat after warm-up, and
 * a full render must still succeed afterwards. Skips on a machine without the engine.
 */
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok, type Analysis, type EditPlan } from '@reelsmith/schema';
import { loadedCanvasKitHeapBytes } from '@reelsmith/render';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRealDraftRenderer } from '../../src/adapters/real/real-draft-renderer.adapter.js';
import { createRealReelRenderer } from '../../src/adapters/real/real-reel-renderer.adapter.js';
import { reelEngines, type ReelParts } from '../../src/container-clips.js';
import { draftEngines } from '../../src/container-draft.js';
import { createRealEngine, openReelParts } from '../../src/container-real.js';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import { realEngineMissing, realEnv } from '../real-engine.js';
import {
  REPO_STYLES,
  captureSink,
  draftPlan,
  draftWindows,
  speechClip,
  testClip,
} from './draft-range-support.js';

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const MB = 1024 * 1024;
const WINDOWS = 40;
const WARM_UP = 10;

interface Shared {
  readonly dir: string;
  readonly parts: ReelParts;
  readonly analysis: Analysis;
  readonly plan: EditPlan;
}

let shared: Shared | undefined;

async function setup(): Promise<Shared> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-draft-soak-')));
  const workDir = join(dir, '.work');
  const env = realEnv({ REELSMITH_STYLES_DIR: REPO_STYLES });
  const options = { env, homeDir: dir, workDir, logger: silent };
  const engine = await createRealEngine(options);
  const opened = await openReelParts(options);
  if (!engine.ok || !opened.ok) throw new Error('the real engine did not start');
  const clipPath = await speechClip(dir);
  const analysed = await engine.value.analyzer.analyze({ path: clipPath, workDir, language: 'en' });
  if (!analysed.ok) throw new Error(`${analysed.error.code}: ${analysed.error.message}`);
  const media = {
    brollPath: await testClip(dir, 'broll.mp4'),
    videoPath: await testClip(dir, 'visual.mp4', '1280x720'),
  };
  const plan = draftPlan(analysed.value, media);
  return { dir, parts: opened.value.parts, analysis: analysed.value, plan };
}

type Cancel = 'none' | 'mid-draw' | 'set-up';

const cancelOf = (i: number): Cancel => (['none', 'mid-draw', 'set-up'] as const)[i % 3] ?? 'none';

/** One draft window drawn into a sink that only hashes; cancelled as `cancel` says. */
async function draftOnce(s: Shared, req: { index: number; cancel: Cancel }) {
  const windows = draftWindows(s.plan, s.analysis);
  const window = windows[req.index % windows.length];
  if (window === undefined) throw new Error('no windows');
  const controller = new AbortController();
  const hashes: string[] = [];
  const sink = captureSink(hashes);
  const renderer = createRealDraftRenderer({
    ...draftEngines(s.parts),
    openDraftEncoder: () =>
      Promise.resolve(
        ok({
          ...sink,
          write: (frame: Uint8Array) => {
            if (req.cancel === 'mid-draw' && hashes.length === 3) controller.abort();
            return sink.write(frame);
          },
        }),
      ),
  });
  if (req.cancel === 'set-up') {
    setTimeout(() => {
      controller.abort();
    }, 0);
  }
  const { startMs, endMs } = window;
  return renderer.video({
    plan: s.plan,
    analysis: s.analysis,
    ...{ startMs, endMs, stride: 2 as const, scale: 0.5 as const },
    outPath: join(s.dir, 'unused.mp4'),
    signal: controller.signal,
  });
}

const missing = realEngineMissing();
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS });

describe.skipIf(missing !== undefined)(`draft soak (${missing ?? 'ready'})`, () => {
  beforeAll(async () => {
    shared = await setup();
  }, 10 * REAL_TEST_TIMEOUT_MS);

  afterAll(async () => {
    if (shared !== undefined) await rm(shared.dir, { recursive: true, force: true });
  });

  it(
    'keeps the CanvasKit heap flat over many drafts, cancelled or not',
    async () => {
      const s = shared;
      if (s === undefined) throw new Error('no set-up');
      const heap: number[] = [];
      for (let index = 0; index < WINDOWS; index += 1) {
        const cancel = cancelOf(index);
        const drawn = await draftOnce(s, { index, cancel });
        if (cancel === 'none' && !drawn.ok)
          throw new Error(`${drawn.error.code}: ${drawn.error.message}`);
        if (cancel !== 'none' && !drawn.ok) expect(drawn.error.code).toBe('ABORTED');
        heap.push((await loadedCanvasKitHeapBytes()) / MB);
      }
      const rss = Math.round(process.memoryUsage().rss / MB);
      process.stderr.write(
        `CanvasKit heap MB: ${heap.map(Math.round).join(', ')}; RSS ${String(rss)} MB\n`,
      );
      // Before the fix each draft leaked at least its 8 MB stage (30 drafts: 240 MB or more).
      expect((heap.at(-1) ?? 0) - (heap[WARM_UP - 1] ?? 0)).toBeLessThan(32);
    },
    20 * REAL_TEST_TIMEOUT_MS,
  );

  it('still renders the full reel after the drafts', async () => {
    const s = shared;
    if (s === undefined) throw new Error('no set-up');
    const renderer = createRealReelRenderer(reelEngines(s.parts));
    const rendered = await renderer.render({
      plan: s.plan,
      analysis: s.analysis,
      outPath: join(s.dir, 'full.mp4'),
    });
    expect(rendered.ok ? 'ok' : `${rendered.error.code}: ${rendered.error.message}`).toBe('ok');
  });
});
