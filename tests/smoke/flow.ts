// The reel-making flow an agent follows over MCP: analyze → load analysis → plan_edit → render →
// load report → look. Shared by `pnpm mcp:smoke`, `pnpm golden:run` and `pnpm style:check`.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  AnalysisSchema,
  RenderReportSchema,
  type Analysis,
  type EditPlan,
  type RenderReport,
} from '@reelsmith/schema';
import { resolveRecipe, type Recipe } from '../golden/harness/recipe.js';
import type { SmokeClient, ToolOutcome } from './smoke-client.js';

/** The repo root: the nearest folder up from here with pnpm-workspace.yaml (src or dist). */
export function repoRoot(from: string): string {
  let dir = from;
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`no pnpm-workspace.yaml above ${from}`);
    dir = parent;
  }
  return dir;
}

/** The built MCP server, started by every flow client. */
export const MAIN_JS = join(repoRoot(import.meta.dirname), 'packages/mcp/dist/main.js');

/** Wall-clock seconds per stage, in the order they ran. */
export type Timings = [string, number][];

async function timed<T>(timings: Timings, stage: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await work();
  } finally {
    timings.push([stage, (performance.now() - started) / 1000]);
  }
}

function fail(step: string, outcome: ToolOutcome): never {
  throw new Error(`${step} failed:\n${outcome.text}`);
}

interface ClipRequest {
  readonly clip: string;
  readonly language: string | undefined;
}

/** analyze; past the wait budget: job_status until done, then analyze again (instant). */
export async function analyzeClip(client: SmokeClient, req: ClipRequest): Promise<string> {
  const args = {
    clipPath: req.clip,
    ...(req.language === undefined ? {} : { language: req.language }),
  };
  let outcome = await client.call('analyze', args);
  const jobId = outcome.structured['jobId'];
  if (outcome.structured['analysisId'] === undefined && typeof jobId === 'string') {
    const done = await client.untilDone(jobId);
    if (done.structured['state'] !== 'succeeded') fail('analyze', done);
    outcome = await client.call('analyze', args);
  }
  const analysisId = outcome.structured['analysisId'];
  if (outcome.isError || typeof analysisId !== 'string') fail('analyze', outcome);
  return analysisId;
}

/** `<home>/.work/<analysisId>/analysis.json`, written by analyze as { analysis, stamp }. */
function analysisFile(home: string, analysisId: string): string {
  return join(home, '.work', analysisId, 'analysis.json');
}

export async function loadAnalysis(home: string, analysisId: string): Promise<Analysis> {
  const raw = JSON.parse(await readFile(analysisFile(home, analysisId), 'utf8')) as {
    analysis: unknown;
  };
  return AnalysisSchema.parse(raw.analysis);
}

export interface PlanRequest {
  readonly analysis: Analysis;
  readonly recipe: Recipe;
  /** Where the run's generated B-roll pictures are; needed only for a recipe with `broll`. */
  readonly brollDir?: string;
}

export async function planRecipe(client: SmokeClient, req: PlanRequest) {
  const { analysis, recipe } = req;
  const resolved = resolveRecipe(
    recipe,
    analysis,
    req.brollDir === undefined ? {} : { brollDir: req.brollDir },
  );
  if (!resolved.ok) throw new Error(`recipe: ${resolved.error.join('; ')}`);
  const outcome = await client.call('plan_edit', { plan: resolved.value });
  const planId = outcome.structured['planId'];
  if (outcome.isError || typeof planId !== 'string') fail('plan_edit', outcome);
  return { planId, plan: resolved.value };
}

/** render, then job_status until done. `force` renders again even when the plan was rendered. */
export async function renderPlan(client: SmokeClient, planId: string, force = false) {
  const started = await client.call('render', force ? { planId, force } : { planId });
  const jobId = started.structured['jobId'];
  if (started.isError || typeof jobId !== 'string') fail('render', started);
  const done =
    started.structured['state'] === 'succeeded' ? started : await client.untilDone(jobId);
  const outputPath = done.structured['outputPath'];
  if (done.structured['state'] !== 'succeeded' || typeof outputPath !== 'string')
    fail('render', done);
  return { jobId, outputPath };
}

/** look at the finished reel; the middle image is written to `still` when given. */
async function lookAt(client: SmokeClient, jobId: string, still: string | undefined) {
  const outcome = await client.call('look', { jobId });
  if (outcome.isError || outcome.images.length === 0) fail('look', outcome);
  const middle = outcome.images[Math.floor(outcome.images.length / 2)];
  if (still !== undefined && middle !== undefined) {
    await writeFile(still, Buffer.from(middle.data, 'base64'));
  }
  return outcome.structured['frames'];
}

export async function loadReport(home: string, jobId: string): Promise<RenderReport | undefined> {
  const raw = JSON.parse(await readFile(join(home, '.work', 'jobs', `${jobId}.json`), 'utf8')) as {
    result?: { report?: unknown };
  };
  const parsed = RenderReportSchema.safeParse(raw.result?.report);
  return parsed.success ? parsed.data : undefined;
}

/** The server's environment: real mode (never fake), with this home. */
export function serverEnv(home: string): Record<string, string> {
  const env = { ...process.env, REELSMITH_HOME: home } as Record<string, string>;
  delete env['REELSMITH_FAKE'];
  return env;
}

export interface FlowOptions extends ClipRequest {
  readonly home: string;
  readonly still: string | undefined;
  /** The recipe to plan for this analysis (smoke: the automatic recipe). */
  readonly recipeFor: (analysis: Analysis) => Recipe;
  /** Already in the home's cache (a pinned golden run): analyze is not called. */
  readonly analysisId?: string;
  /** Where the run's generated B-roll pictures are (a recipe with `broll` needs it). */
  readonly brollDir?: string;
  readonly timings: Timings;
}

export interface Reel {
  readonly analysis: Analysis;
  readonly planId: string;
  readonly plan: EditPlan;
  readonly jobId: string;
  readonly outputPath: string;
  readonly frames: unknown;
  readonly report: RenderReport | undefined;
}

export async function makeReel(client: SmokeClient, opts: FlowOptions): Promise<Reel> {
  const { timings } = opts;
  const analysisId =
    opts.analysisId ?? (await timed(timings, 'analyze', () => analyzeClip(client, opts)));
  const analysis = await loadAnalysis(opts.home, analysisId);
  const recipe = opts.recipeFor(analysis);
  const planned = await timed(timings, 'plan', () =>
    planRecipe(client, {
      analysis,
      recipe,
      ...(opts.brollDir === undefined ? {} : { brollDir: opts.brollDir }),
    }),
  );
  const rendered = await timed(timings, 'render', () => renderPlan(client, planned.planId));
  const frames = await timed(timings, 'look', () => lookAt(client, rendered.jobId, opts.still));
  const report = await loadReport(opts.home, rendered.jobId);
  return { analysis, ...planned, ...rendered, frames, report };
}
