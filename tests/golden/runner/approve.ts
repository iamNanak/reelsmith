// pnpm golden:approve [--clip id] [--run dir] [--expected dir] --yes
//
// Copies a golden run into expected/<clip>.<style>/ and writes expected/expected.lock.json.
// Without --yes it only prints what would change.
import { join } from 'node:path';
import { runTool } from '../harness/run-tool.js';
import { repoRoot } from '../../smoke/flow.js';
import { approvableCases, approveCases, diffCase, newestRun } from './approve-files.js';
import { LOCK_FILE } from './lock.js';
import { parseApproveArgs, type ApproveOptions } from './options.js';

async function gitCommit(): Promise<string> {
  const root = repoRoot(import.meta.dirname);
  const run = await runTool({ bin: 'git', args: ['-C', root, 'rev-parse', 'HEAD'] });
  return run.ok ? run.value.stdout.trim() : 'unknown';
}

async function printDiff(ids: readonly string[], run: string, expectedDir: string) {
  for (const id of ids) {
    console.log(`case     ${id}`);
    for (const { file, change } of await diffCase(join(run, id), join(expectedDir, id)))
      console.log(`  ${change.padEnd(7)} ${file}`);
  }
}

async function approve(opts: ApproveOptions): Promise<number> {
  const run = opts.run ?? newestRun(opts.outputDir);
  if (run === undefined) throw new Error(`no golden run in ${opts.outputDir}; run pnpm golden:run`);
  const ids = approvableCases(run, opts.clip);
  if (!ids.ok) throw new Error(ids.error);
  console.log(`run      ${run}\nexpected ${opts.expectedDir}`);
  await printDiff(ids.value, run, opts.expectedDir);
  if (!opts.yes) {
    console.log('dry run: nothing written; pass --yes to approve');
    return 0;
  }
  const commit = await gitCommit();
  await approveCases(ids.value, {
    run,
    expectedDir: opts.expectedDir,
    gitCommit: commit,
    now: new Date(),
  });
  console.log(`approved ${String(ids.value.length)} cases · ${join(opts.expectedDir, LOCK_FILE)}`);
  return 0;
}

async function main(): Promise<number> {
  const opts = parseApproveArgs(process.argv.slice(2));
  if (!opts.ok) {
    console.error(opts.error);
    return 2;
  }
  try {
    return await approve(opts.value);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

process.exitCode = await main();
