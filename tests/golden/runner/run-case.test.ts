// Edge cases of one golden case, with a fake MCP client instead of the real server.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecipeSchema } from '../harness/recipe.js';
import type { SmokeClient, ToolOutcome } from '../../smoke/smoke-client.js';
import { repoRoot } from '../../smoke/flow.js';
import { runCase, type RunContext } from './run-case.js';
import type { GoldenCase } from './recipes.js';

const examples = join(import.meta.dirname, '../../../docs/examples');
const exampleAnalysis = JSON.parse(
  readFileSync(join(examples, 'billboard-analysis.json'), 'utf8'),
) as { id: string };

const goldenCase = (featured: string): GoldenCase => {
  const recipe = RecipeSchema.parse({
    clip: 'talking-head-01',
    style: 'billboard-fixture',
    canvases: ['9:16'],
    cuts: 'none',
    featured: [{ id: 'f-1', text: featured }],
  });
  return {
    id: 'talking-head-01.billboard-fixture',
    clipId: 'talking-head-01',
    style: 'billboard-fixture',
    recipe,
  };
};

const outcome = (structured: Record<string, unknown>): ToolOutcome => ({
  text: '',
  structured,
  isError: false,
  images: [],
});

function fakeClient(call: SmokeClient['call']): SmokeClient {
  return {
    call,
    untilDone: () => Promise.reject(new Error('not used')),
    stderrTail: () => '{"level":"error","msg":"server stopped: boom"}',
    close: () => Promise.resolve(),
  };
}

function context(overrides: Partial<RunContext> & Pick<RunContext, 'startClient'>): RunContext {
  const runDir = mkdtempSync(join(tmpdir(), 'golden-case-'));
  const clip = join(runDir, 'clip.webm');
  writeFileSync(clip, 'clip');
  return {
    runDir,
    home: join(runDir, 'home'),
    mode: 'fresh',
    expectedDir: join(runDir, 'expected'),
    root: repoRoot(import.meta.dirname),
    timeoutMs: 5_000,
    clipFile: () => clip,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('runCase', () => {
  it('skips a missing clip with the fetch hint', async () => {
    const ctx = context({ startClient: () => Promise.reject(new Error('not started')) });

    const report = await runCase(
      goldenCase('store'),
      { ...ctx, clipFile: () => '/nope.webm' },
      { determinism: false },
    );

    expect(report.checks).toEqual([
      expect.objectContaining({
        name: 'clip',
        status: 'skip',
        detail: expect.stringContaining('pnpm golden:fetch') as string,
      }),
    ]);
  });

  it('fails a missing clip under REELSMITH_GOLDEN_REQUIRE=1', async () => {
    vi.stubEnv('REELSMITH_GOLDEN_REQUIRE', '1');
    const ctx = context({ startClient: () => Promise.reject(new Error('not started')) });

    const report = await runCase(
      goldenCase('store'),
      { ...ctx, clipFile: () => '/nope.webm' },
      { determinism: false },
    );

    expect(report.checks[0]?.status).toBe('fail');
  });

  it('fails with the server log tail when the server crashes, without throwing', async () => {
    const ctx = context({
      startClient: () =>
        Promise.resolve(fakeClient(() => Promise.reject(new Error('Connection closed')))),
    });

    const report = await runCase(goldenCase('store'), ctx, { determinism: false });

    expect(report.checks.at(-1)).toMatchObject({ name: 'run', status: 'fail' });
    expect(report.checks.at(-1)?.detail).toContain('Connection closed');
    expect(report.checks.at(-1)?.detail).toContain('server stopped: boom');
  });

  it('fails with a timeout when the server hangs', async () => {
    const hang = () => new Promise<ToolOutcome>(() => undefined);
    const ctx = context({ startClient: () => Promise.resolve(fakeClient(hang)), timeoutMs: 20 });

    const report = await runCase(goldenCase('store'), ctx, { determinism: false });

    expect(report.checks.at(-1)?.detail).toContain('talking-head-01.billboard-fixture timed out');
  });

  it('fails naming the recipe word that is not in the transcript', async () => {
    const ctx = context({
      startClient: () =>
        Promise.resolve(
          fakeClient(() => Promise.resolve(outcome({ analysisId: exampleAnalysis.id }))),
        ),
    });
    const work = join(ctx.home, '.work', exampleAnalysis.id);
    mkdirSync(work, { recursive: true });
    writeFileSync(join(work, 'analysis.json'), JSON.stringify({ analysis: exampleAnalysis }));

    const report = await runCase(goldenCase('banana'), ctx, { determinism: false });

    expect(report.checks.at(-1)?.detail).toContain(
      'recipe word "banana" (nth 1) not in transcript',
    );
  });

  it('notes a pinned request without an approved analysis and runs analyze', async () => {
    const ctx = context({
      mode: 'pinned',
      startClient: () => Promise.resolve(fakeClient(() => Promise.reject(new Error('stop here')))),
    });

    const report = await runCase(goldenCase('store'), ctx, { determinism: false });

    expect(report.checks[0]).toMatchObject({ name: 'pinned', status: 'skip' });
  });
});
