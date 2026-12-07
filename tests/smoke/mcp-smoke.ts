// pnpm mcp:smoke <clip> [--style id] [--language xx] [--still out.jpg]
//
// Starts the built server (packages/mcp/dist/main.js) in real mode over stdio and makes a reel
// the way an agent would: analyze → plan_edit (automatic recipe) → render → job_status → look.
// Prints wall-clock time per stage, the output path and the golden checks; exits 1 on failure.
// REELSMITH_HOME (default ~/Movies/Reelsmith) and REELSMITH_STYLES_DIR pass through to the server.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AnalysisSchema,
  RenderReportSchema,
  type Analysis,
  type RenderReport,
} from '@reelsmith/schema';
import { resolveRecipe } from '../golden/harness/recipe.js';
import { autoRecipe, longestKeptWord } from './auto-recipe.js';
import { runSmokeChecks } from './smoke-checks.js';
import { startSmokeClient, type SmokeClient, type ToolOutcome } from './smoke-client.js';

/** The repo root: the nearest folder up from here with pnpm-workspace.yaml (src or dist). */
function repoRoot(from: string): string {
  let dir = from;
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`no pnpm-workspace.yaml above ${from}`);
    dir = parent;
  }
  return dir;
}

const MAIN_JS = join(repoRoot(import.meta.dirname), 'packages/mcp/dist/main.js');

interface Options {
  readonly clip: string;
  readonly style: string;
  readonly language: string | undefined;
  readonly still: string | undefined;
  readonly home: string;
}

function readOptions(): Options {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      style: { type: 'string', default: 'billboard' },
      language: { type: 'string' },
      still: { type: 'string' },
    },
  });
  const [clip] = positionals;
  if (clip === undefined)
    throw new Error('usage: pnpm mcp:smoke <clip> [--style id] [--language xx] [--still out.jpg]');
  const home = (process.env['REELSMITH_HOME'] ?? '').replace(/^~(?=$|\/)/, homedir());
  return {
    clip: resolve(clip),
    style: values.style,
    language: values.language,
    still: values.still === undefined ? undefined : resolve(values.still),
    home: home === '' ? join(homedir(), 'Movies', 'Reelsmith') : resolve(home),
  };
}

const timings: [string, number][] = [];

async function timed<T>(stage: string, work: () => Promise<T>): Promise<T> {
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

/** analyze; past the wait budget: job_status until done, then analyze again (instant). */
async function analyze(client: SmokeClient, opts: Options): Promise<string> {
  const args = {
    clipPath: opts.clip,
    ...(opts.language === undefined ? {} : { language: opts.language }),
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

async function loadAnalysis(home: string, analysisId: string): Promise<Analysis> {
  const raw = JSON.parse(
    await readFile(join(home, '.work', analysisId, 'analysis.json'), 'utf8'),
  ) as {
    analysis: unknown;
  };
  return AnalysisSchema.parse(raw.analysis);
}

async function plan(client: SmokeClient, analysis: Analysis, style: string) {
  const resolved = resolveRecipe(autoRecipe(analysis, style), analysis);
  if (!resolved.ok) throw new Error(`recipe: ${resolved.error.join('; ')}`);
  const outcome = await client.call('plan_edit', { plan: resolved.value });
  const planId = outcome.structured['planId'];
  if (outcome.isError || typeof planId !== 'string') fail('plan_edit', outcome);
  return { planId, plan: resolved.value };
}

async function render(client: SmokeClient, planId: string) {
  const started = await client.call('render', { planId });
  const jobId = started.structured['jobId'];
  if (started.isError || typeof jobId !== 'string') fail('render', started);
  const done =
    started.structured['state'] === 'succeeded' ? started : await client.untilDone(jobId);
  const outputPath = done.structured['outputPath'];
  if (done.structured['state'] !== 'succeeded' || typeof outputPath !== 'string')
    fail('render', done);
  return { jobId, outputPath };
}

async function look(client: SmokeClient, jobId: string, still: string | undefined) {
  const outcome = await client.call('look', { jobId });
  if (outcome.isError || outcome.images.length === 0) fail('look', outcome);
  const middle = outcome.images[Math.floor(outcome.images.length / 2)];
  if (still !== undefined && middle !== undefined) {
    await writeFile(still, Buffer.from(middle.data, 'base64'));
  }
  return outcome.structured['frames'];
}

async function loadReport(home: string, jobId: string): Promise<RenderReport | undefined> {
  const raw = JSON.parse(await readFile(join(home, '.work', 'jobs', `${jobId}.json`), 'utf8')) as {
    result?: { report?: unknown };
  };
  const parsed = RenderReportSchema.safeParse(raw.result?.report);
  return parsed.success ? parsed.data : undefined;
}

function serverEnv(home: string): Record<string, string> {
  const env = { ...process.env, REELSMITH_HOME: home } as Record<string, string>;
  delete env['REELSMITH_FAKE'];
  return env;
}

async function makeReel(client: SmokeClient, opts: Options) {
  const analysisId = await timed('analyze', () => analyze(client, opts));
  const analysis = await loadAnalysis(opts.home, analysisId);
  const planned = await timed('plan', () => plan(client, analysis, opts.style));
  const rendered = await timed('render', () => render(client, planned.planId));
  const frames = await timed('look', () => look(client, rendered.jobId, opts.still));
  const report = await loadReport(opts.home, rendered.jobId);
  return { analysis, ...planned, ...rendered, frames, report };
}

type Reel = Awaited<ReturnType<typeof makeReel>>;

function printReel(reel: Reel, opts: Options): void {
  const featured = longestKeptWord(reel.analysis);
  console.log(`clip     ${opts.clip}`);
  console.log(
    `analysis ${reel.analysis.id} · ${String(reel.analysis.transcript.words.length)} words · ${String(reel.analysis.suggestedCuts.length)} suggested cuts · person mask ${reel.analysis.masks.person}`,
  );
  console.log(
    `plan     ${reel.planId} · style ${opts.style} · featured "${featured?.text ?? '-'}" (word ${String(featured?.index ?? '-')})`,
  );
  console.log(`output   ${reel.outputPath}`);
  console.log(
    `look     ${JSON.stringify(reel.frames)}${opts.still === undefined ? '' : ` · still ${opts.still}`}`,
  );
  for (const issue of reel.report?.issues ?? [])
    console.log(`warning  ${issue.code}: ${issue.message}`);
}

function printTimings(): void {
  const total = timings.reduce((sum, [, seconds]) => sum + seconds, 0);
  for (const [stage, seconds] of [...timings, ['total', total] as [string, number]]) {
    console.log(`time     ${stage.padEnd(8)} ${seconds.toFixed(1).padStart(6)} s`);
  }
}

async function main(): Promise<number> {
  const opts = readOptions();
  if (!existsSync(MAIN_JS)) throw new Error(`${MAIN_JS} is missing; run pnpm build first`);
  const client = await startSmokeClient({ mainJs: MAIN_JS, env: serverEnv(opts.home) });
  try {
    const reel = await makeReel(client, opts);
    printReel(reel, opts);
    printTimings();
    const checks = await runSmokeChecks({ ...reel, plan: reel.plan });
    for (const check of checks)
      console.log(`check    ${check.status.padEnd(4)} ${check.name}: ${check.detail}`);
    return checks.some((check) => check.status === 'fail') ? 1 : 0;
  } catch (error) {
    printTimings();
    console.error(error instanceof Error ? error.message : String(error));
    console.error(`server log (last lines):\n${client.stderrTail()}`);
    return 1;
  } finally {
    await client.close();
  }
}

process.exitCode = await main();
