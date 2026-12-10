// pnpm golden:run [--set smoke|all] [--clip id] [--style id] [--pinned|--fresh]
//
// Re-renders golden cases through the real MCP server and compares them with the approved
// references in expected/. Writes output/<run>/report.md, report.json and stills; exits 1 on
// any failed check. Runs on a Mac with whisper models and the Vision helper; CI has neither.
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { overallStatus, writeReport, type ClipReport } from '../harness/report.js';
import { MAIN_JS, repoRoot } from '../../smoke/flow.js';
import { startSmokeClient } from '../../smoke/smoke-client.js';
import { parseRunArgs, runName, type RunOptions } from './options.js';
import { loadCases, selectCases } from './recipes.js';
import { runCase, type RunContext } from './run-case.js';

const DEFAULT_TIMEOUT_MS = 20 * 60_000;

function context(opts: RunOptions, runDir: string): RunContext {
  const timeout = Number(process.env['REELSMITH_GOLDEN_TIMEOUT_MS'] ?? DEFAULT_TIMEOUT_MS);
  return {
    runDir,
    home: join(runDir, 'home'),
    mode: opts.mode,
    expectedDir: opts.expectedDir,
    root: repoRoot(import.meta.dirname),
    startClient: (env) => startSmokeClient({ mainJs: MAIN_JS, env }),
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS,
  };
}

function printCase(report: ClipReport): void {
  console.log(`case     ${report.clip}`);
  for (const check of report.checks) {
    const [first = '', ...rest] = check.detail.split('\n');
    console.log(`  ${check.status.padEnd(4)} ${check.name}: ${first}`);
    for (const line of rest) console.log(`         ${line}`);
  }
}

async function runAll(opts: RunOptions): Promise<number> {
  const cases = selectCases(loadCases(), opts);
  if (cases.length === 0) throw new Error('no golden recipe matches --set/--clip/--style');
  const runDir = join(opts.outputDir, runName(new Date()));
  const ctx = context(opts, runDir);
  console.log(`run      ${runDir} · ${String(cases.length)} cases · mode ${opts.mode}`);
  const reports: ClipReport[] = [];
  for (const [index, c] of cases.entries()) {
    // The first case, and every hook case: the hook draws from frame 0 on every reel.
    const determinism = index === 0 || c.recipe.hook !== undefined;
    const report = await runCase(c, ctx, { determinism });
    printCase(report);
    reports.push(report);
  }
  writeReport(runDir, reports);
  if (process.env['REELSMITH_GOLDEN_KEEP_HOME'] !== '1')
    await rm(ctx.home, { recursive: true, force: true });
  const status = overallStatus(reports);
  console.log(`report   ${join(runDir, 'report.md')} · ${status}`);
  return status === 'fail' ? 1 : 0;
}

async function main(): Promise<number> {
  const opts = parseRunArgs(process.argv.slice(2));
  if (!opts.ok) {
    console.error(opts.error);
    return 2;
  }
  if (!existsSync(MAIN_JS)) throw new Error(`${MAIN_JS} is missing; run pnpm build first`);
  return runAll(opts.value);
}

process.exitCode = await main();
