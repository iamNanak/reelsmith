// One golden case end to end: find the clip, pin or analyze, make the reel through the MCP flow,
// keep its files, run every check. A crash or timeout fails only this case.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { skipped, verdict, type CheckResult } from '../harness/checks/check-result.js';
import { generateBrollFixtures } from '../harness/broll-fixtures.js';
import type { ClipReport } from '../harness/report.js';
import { clipPath, clipsRequired, goldenDir, readManifest, type GoldenClip } from '../manifest.js';
import { makeReel, serverEnv, type Reel } from '../../smoke/flow.js';
import type { SmokeClient } from '../../smoke/smoke-client.js';
import { stylesDirFor } from '../../smoke/styles-dir.js';
import { makeStills, saveArtifacts } from './artifacts.js';
import { caseChecks } from './case-checks.js';
import { renderTwice } from './determinism.js';
import { explainFailure, withTimeout } from './failure.js';
import type { RunMode } from './options.js';
import { seedPinnedCache } from './pin.js';
import type { GoldenCase } from './recipes.js';

export interface RunContext {
  readonly runDir: string;
  /** The run's REELSMITH_HOME. */
  readonly home: string;
  readonly mode: RunMode;
  readonly expectedDir: string;
  readonly root: string;
  readonly startClient: (env: Record<string, string>) => Promise<SmokeClient>;
  readonly timeoutMs: number;
  /** Where a manifest clip lives on disk (tests point this elsewhere). */
  readonly clipFile?: (clip: GoldenClip) => string;
}

interface Prepared {
  readonly clip: string;
  readonly expectedCase: string;
  readonly analysisId: string | undefined;
  readonly notes: CheckResult[];
}

function missingClip(id: string): CheckResult {
  const hint = `clip ${id} is not in tests/golden/clips; run pnpm golden:fetch (see CLIPS.md)`;
  return clipsRequired() ? verdict('clip', { pass: false, detail: hint }) : skipped('clip', hint);
}

/** Pinned when asked (or by default) and an approved analysis exists; otherwise fresh. */
async function prepare(c: GoldenCase, ctx: RunContext): Promise<Prepared | CheckResult> {
  const clip = readManifest().clips.find((entry) => entry.id === c.clipId);
  if (clip === undefined)
    return verdict('clip', { pass: false, detail: `${c.clipId} is not in manifest.json` });
  const path = (ctx.clipFile ?? clipPath)(clip);
  if (!existsSync(path)) return missingClip(c.clipId);
  const expectedCase = join(ctx.expectedDir, c.id);
  const approved = existsSync(join(expectedCase, 'analysis.json'));
  if (ctx.mode === 'fresh' || !approved) {
    const notes =
      ctx.mode === 'pinned' ? [skipped('pinned', 'no approved analysis; ran analyze instead')] : [];
    return { clip: path, expectedCase, analysisId: undefined, notes };
  }
  const seeded = await seedPinnedCache({ expectedCase, home: ctx.home, clipPath: path });
  if (!seeded.ok) return verdict('pinned', { pass: false, detail: seeded.error });
  return { clip: path, expectedCase, analysisId: seeded.value, notes: [] };
}

async function finish(c: GoldenCase, reel: Reel, req: { ctx: RunContext; prep: Prepared }) {
  const { ctx, prep } = req;
  await saveArtifacts(reel, { caseDir: join(ctx.runDir, c.id), home: ctx.home });
  const checks = await caseChecks({
    reel,
    expectedCase: prep.expectedCase,
    labelsPath: join(goldenDir, 'clips', c.clipId, 'labels.txt'),
    pinned: prep.analysisId !== undefined,
  });
  const expectedReel = join(prep.expectedCase, 'reel.mp4');
  const { stills, problems } = await makeStills(reel, {
    caseId: c.id,
    runDir: ctx.runDir,
    expectedReel,
  });
  return { checks: [...prep.notes, ...checks, ...problems], stills };
}

/** The run's generated B-roll pictures, made only for a recipe that uses them. */
async function brollFixtures(c: GoldenCase, ctx: RunContext): Promise<string | undefined> {
  if (c.recipe.broll === undefined) return undefined;
  const dir = join(ctx.runDir, 'broll-fixtures');
  mkdirSync(dir, { recursive: true });
  const made = await generateBrollFixtures(dir);
  if (!made.ok) throw new Error(`broll fixtures: ${made.error}`);
  return dir;
}

async function makeCase(
  client: SmokeClient,
  c: GoldenCase,
  req: { ctx: RunContext; prep: Prepared; determinism: boolean },
) {
  const { ctx, prep } = req;
  const brollDir = await brollFixtures(c, ctx);
  const reel = await makeReel(client, {
    clip: prep.clip,
    language: c.recipe.language,
    home: ctx.home,
    still: undefined,
    recipeFor: () => c.recipe,
    timings: [],
    ...(brollDir === undefined ? {} : { brollDir }),
    ...(prep.analysisId === undefined ? {} : { analysisId: prep.analysisId }),
  });
  const done = await finish(c, reel, req);
  if (!req.determinism || prep.analysisId === undefined) return done;
  const twice = await renderTwice(client, {
    analysis: reel.analysis,
    recipe: c.recipe,
    ...(brollDir === undefined ? {} : { brollDir }),
  });
  return { ...done, checks: [...done.checks, twice] };
}

export async function runCase(
  c: GoldenCase,
  ctx: RunContext,
  flags: { determinism: boolean },
): Promise<ClipReport> {
  const prep = await prepare(c, ctx);
  if (!('expectedCase' in prep)) return { clip: c.id, checks: [prep] };
  const env = { ...serverEnv(ctx.home), REELSMITH_STYLES_DIR: stylesDirFor(c.style, ctx.root) };
  let client: SmokeClient | undefined;
  try {
    client = await ctx.startClient(env);
    const work = makeCase(client, c, { ctx, prep, determinism: flags.determinism });
    const done = await withTimeout(work, { ms: ctx.timeoutMs, label: c.id });
    return { clip: c.id, ...done };
  } catch (error) {
    const message = explainFailure(error instanceof Error ? error.message : String(error));
    const tail = client?.stderrTail() ?? '';
    const detail = tail === '' ? message : `${message}\nserver log (last lines):\n${tail}`;
    return { clip: c.id, checks: [...prep.notes, verdict('run', { pass: false, detail })] };
  } finally {
    await client?.close().catch(() => undefined);
  }
}
