// pnpm mcp:smoke <clip> [--style id] [--language xx] [--still out.jpg]
//
// Starts the built server (packages/mcp/dist/main.js) in real mode over stdio and makes a reel
// the way an agent would: analyze → plan_edit (automatic recipe) → render → job_status → look.
// Prints wall-clock time per stage, the output path and the golden checks; exits 1 on failure.
// REELSMITH_HOME (default ~/Movies/Reelsmith) and REELSMITH_STYLES_DIR pass through to the server.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { autoRecipe, longestKeptWord } from './auto-recipe.js';
import { MAIN_JS, makeReel, serverEnv, type Reel, type Timings } from './flow.js';
import { runSmokeChecks } from './smoke-checks.js';
import { startSmokeClient } from './smoke-client.js';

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

const timings: Timings = [];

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

function autoRecipeFor(style: string) {
  return (analysis: Reel['analysis']) => autoRecipe(analysis, style);
}

async function main(): Promise<number> {
  const opts = readOptions();
  if (!existsSync(MAIN_JS)) throw new Error(`${MAIN_JS} is missing; run pnpm build first`);
  const client = await startSmokeClient({ mainJs: MAIN_JS, env: serverEnv(opts.home) });
  try {
    const recipeFor = autoRecipeFor(opts.style);
    const reel = await makeReel(client, { ...opts, recipeFor, timings });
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
