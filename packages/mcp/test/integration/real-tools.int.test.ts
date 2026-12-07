/**
 * The MCP tools on the real engine (createContainer({ mode: 'real' })), through an in-process
 * SDK client: cancel cleanup with real encode, free output names, the analysis cache across a
 * restart, the machine-wide lock with two servers, and MODEL_MISSING. Skips without the engine.
 */
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import type { ReelRenderer } from '../../src/ports/reel-renderer.port.js';
import { startHarness, untilDone, type Harness, type HarnessOptions } from '../harness.js';
import {
  fixturePlan,
  makeSpeechClip,
  realEngineMissing,
  realEnv,
  realTestEngine,
} from '../real-engine.js';

const missing = realEngineMissing();
// Real analyses and renders, while other heavy integration files run alongside.
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS });
const open: Harness[] = [];
let clips: string;
let shortClip: string;
let longClip: string;

async function tempHome(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), 'reelsmith-real-tools-')));
}

function real(options: HarnessOptions = {}): Promise<Harness> {
  return startHarness({ waitMs: 50_000, realEnv: realEnv(), ...options }).then((h) => {
    open.push(h);
    return h;
  });
}

/** analyze (polling past the wait budget, as an agent does) → plan_edit; returns the planId. */
async function planFor(h: Harness, clipPath: string): Promise<string> {
  let analyzed = await h.call('analyze', { clipPath, language: 'en' });
  if (analyzed.structured['analysisId'] === undefined) {
    await untilDone(h, analyzed.structured['jobId']);
    analyzed = await h.call('analyze', { clipPath, language: 'en' });
  }
  const stored = await h.container.services.work.loadAnalysis(
    String(analyzed.structured['analysisId']),
  );
  if (!stored.ok) throw new Error(`${analyzed.text}\n${stored.error.message}`);
  const planned = await h.call('plan_edit', { plan: fixturePlan(stored.value.analysis) });
  if (planned.isError) throw new Error(planned.text);
  return String(planned.structured['planId']);
}

async function partFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((name) => name.endsWith('.part'));
}

/** Waits until a `.part` file appears in `dir` (the encoder has started writing). */
async function untilPart(dir: string): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if ((await partFiles(dir)).length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('no .part file appeared');
}

describe.skipIf(missing !== undefined)(
  `MCP tools on the real engine (${missing ?? 'ready'})`,
  () => {
    beforeAll(async () => {
      clips = await tempHome();
      shortClip = await makeSpeechClip(clips, { name: 'take1.mp4' });
      longClip = await makeSpeechClip(clips, { name: 'long-take.mp4', repeat: 3 });
    }, 120_000);

    afterEach(async () => {
      await Promise.all(open.splice(0).map((h) => h.close()));
    });

    afterAll(async () => {
      await rm(clips, { recursive: true, force: true });
    });

    it('cancelling a render stops real encode and leaves no .part and no reel', async () => {
      const h = await real({ waitMs: 2_000 });
      const planId = await planFor(h, longClip);
      const started = await h.call('render', { planId });
      const jobId = started.structured['jobId'];
      await untilPart(h.home);
      const cancelled = await h.call('job_status', { jobId, cancel: true });
      expect(cancelled.structured['state']).toBe('cancelled');
      expect(await partFiles(h.home)).toEqual([]);
      expect(existsSync(join(h.home, 'long-take.mp4'))).toBe(false);
    });

    it('a taken output name gets the next free name; the old file is untouched', async () => {
      const h = await real();
      await writeFile(join(h.home, 'take1.mp4'), 'an older reel');
      const planId = await planFor(h, shortClip);
      const rendered = await h.call('render', { planId });
      const done =
        rendered.structured['state'] === 'succeeded'
          ? rendered
          : await untilDone(h, rendered.structured['jobId']);
      expect(done.structured['outputPath']).toBe(join(h.home, 'take1 (2).mp4'));
      expect(existsSync(join(h.home, 'take1 (2).mp4'))).toBe(true);
      expect(existsSync(join(h.home, 'take1.mp4'))).toBe(true);
    });

    it('a second server on the same home reuses the finished analysis', async () => {
      const home = await tempHome();
      const first = await real({ home });
      const analyzed = await first.call('analyze', { clipPath: shortClip, language: 'en' });
      expect(analyzed.structured['analysisId']).toBeDefined();
      await first.close();
      open.splice(open.indexOf(first), 1);
      const second = await real({ home });
      const startedAt = Date.now();
      const again = await second.call('analyze', { clipPath: shortClip, language: 'en' });
      expect(again.structured['analysisId']).toBe(analyzed.structured['analysisId']);
      expect(Date.now() - startedAt).toBeLessThan(3_000);
      const jobs = await readdir(join(home, '.work', 'jobs'));
      expect(jobs.filter((name) => name.startsWith('aj-'))).toHaveLength(1);
      await rm(home, { recursive: true, force: true });
    });

    it('two servers on one home never render at once with the real engine', async () => {
      const home = await tempHome();
      let active = 0;
      let maxActive = 0;
      const counted = (renderer: ReelRenderer): ReelRenderer => ({
        render: async (req) => {
          maxActive = Math.max(maxActive, ++active);
          try {
            return await renderer.render(req);
          } finally {
            active -= 1;
          }
        },
      });
      const server = async (pid: number): Promise<Harness> => {
        const engine = await realTestEngine({ workDir: join(home, '.work') });
        const processInfo = { pid, isAlive: () => true };
        const overrides = { ...engine, renderer: counted(engine.renderer), processInfo };
        return real({ home, waitMs: 2_000, overrides });
      };
      const [a, b] = [await server(71_001), await server(71_002)];
      const planA = await planFor(a, shortClip);
      const planB = await planFor(b, longClip);
      const [jobA, jobB] = await Promise.all([
        a.call('render', { planId: planA }),
        b.call('render', { planId: planB }),
      ]);
      const [doneA, doneB] = await Promise.all([
        untilDone(a, jobA.structured['jobId']),
        untilDone(b, jobB.structured['jobId']),
      ]);
      expect([doneA.structured['state'], doneB.structured['state']]).toEqual([
        'succeeded',
        'succeeded',
      ]);
      expect(maxActive).toBe(1);
      await rm(home, { recursive: true, force: true });
    });

    it('analyze answers MODEL_MISSING with the install_assets call when no model is installed', async () => {
      const noModels = await tempHome();
      const h = await real({ realEnv: realEnv({ REELSMITH_MODELS_DIR: noModels }) });
      const analyzed = await h.call('analyze', { clipPath: shortClip, language: 'en' });
      const outcome =
        analyzed.structured['state'] === 'failed'
          ? analyzed
          : await untilDone(h, analyzed.structured['jobId']);
      expect(outcome.isError).toBe(true);
      expect(outcome.structured['error']).toMatchObject({ code: 'MODEL_MISSING' });
      expect(outcome.text).toContain('install_assets {"ids":["model:whisper-base.en"]}');
      await rm(noModels, { recursive: true, force: true });
    });
  },
);
