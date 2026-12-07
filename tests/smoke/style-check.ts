// pnpm style:check <id>
//
// Checks a style folder (files parse, fonts ship, captions.json, slots/binders/markers through
// render's public API), then renders it on talking-head-01 through the MCP flow and saves
// preview stills. Prints a pass/fail list; exits 1 on any failure.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Analysis } from '@reelsmith/schema';
import { skipped, verdict, type CheckResult } from '../golden/harness/checks/check-result.js';
import { resolveRecipe, type Recipe } from '../golden/harness/recipe.js';
import { clipPath, goldenDir, readManifest } from '../golden/manifest.js';
import { grabStill } from '../golden/runner/measure.js';
import { runName } from '../golden/runner/options.js';
import { seedPinnedCache } from '../golden/runner/pin.js';
import { loadCases } from '../golden/runner/recipes.js';
import { stillTimes } from '../golden/runner/still-times.js';
import { autoRecipe } from './auto-recipe.js';
import * as flow from './flow.js';
import { startSmokeClient, type SmokeClient } from './smoke-client.js';
import { checkStyleFolder, checkStyleSlots } from './style-files.js';
import { stylesDirFor } from './styles-dir.js';

const PREVIEW_CLIP = 'talking-head-01';

interface Preview {
  readonly id: string;
  readonly stylesDir: string;
  readonly outDir: string;
  readonly home: string;
}

/** The golden recipe for this style when there is one, else the automatic recipe. */
function recipeFor(id: string, analysis: Analysis): Recipe {
  const golden = loadCases().find((c) => c.clipId === PREVIEW_CLIP && c.style === id);
  return golden?.recipe ?? autoRecipe(analysis, id);
}

/** An approved talking-head-01 analysis of any style saves running whisper again. */
async function analysisIdFor(client: SmokeClient, p: Preview, clip: string): Promise<string> {
  const expected = join(goldenDir, 'expected');
  const cases = existsSync(expected) ? readdirSync(expected) : [];
  const approved = cases.find((name) => name.startsWith(`${PREVIEW_CLIP}.`));
  if (approved !== undefined) {
    const seeded = await seedPinnedCache({
      expectedCase: join(expected, approved),
      home: p.home,
      clipPath: clip,
    });
    if (seeded.ok) return seeded.value;
  }
  return flow.analyzeClip(client, { clip, language: undefined });
}

async function stills(
  reel: { outputPath: string; jobId: string },
  p: Preview,
): Promise<CheckResult> {
  const report = await flow.loadReport(p.home, reel.jobId);
  const saved: string[] = [];
  for (const { name, atMs } of report === undefined ? [] : stillTimes(report)) {
    const out = join(p.outDir, `${name}.jpg`);
    const grabbed = await grabStill({ reel: reel.outputPath, atMs, out });
    if (!grabbed.ok) return verdict('preview', { pass: false, detail: grabbed.error });
    saved.push(out);
  }
  return verdict('preview', {
    pass: saved.length > 0,
    detail: `stills: ${saved.join(', ') || 'none'}`,
  });
}

async function renderPreview(
  client: SmokeClient,
  p: Preview,
  clip: string,
): Promise<CheckResult[]> {
  const analysis = await flow.loadAnalysis(p.home, await analysisIdFor(client, p, clip));
  const recipe = recipeFor(p.id, analysis);
  const plan = resolveRecipe(recipe, analysis);
  if (!plan.ok) return [verdict('recipe', { pass: false, detail: plan.error.join('; ') })];
  const slots = await checkStyleSlots(p.stylesDir, { plan: plan.value, analysis });
  if (slots.status === 'fail') return [slots];
  const planned = await flow.planRecipe(client, analysis, recipe);
  const rendered = await flow.renderPlan(client, planned.planId);
  const render = verdict('render', { pass: true, detail: rendered.outputPath });
  return [slots, render, await stills(rendered, p)];
}

async function preview(p: Preview): Promise<CheckResult[]> {
  const clip = readManifest().clips.find((entry) => entry.id === PREVIEW_CLIP);
  const path = clip === undefined ? '' : clipPath(clip);
  if (!existsSync(path))
    return [skipped('preview', `${PREVIEW_CLIP} is missing; run pnpm golden:fetch`)];
  const env = { ...flow.serverEnv(p.home), REELSMITH_STYLES_DIR: p.stylesDir };
  const client = await startSmokeClient({ mainJs: flow.MAIN_JS, env });
  try {
    return await renderPreview(client, p, path);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [verdict('render', { pass: false, detail: `${message}\n${client.stderrTail()}` })];
  } finally {
    await client.close();
  }
}

async function main(): Promise<number> {
  const id = process.argv[2];
  if (id === undefined || id.startsWith('-')) throw new Error('usage: pnpm style:check <id>');
  const stylesDir = stylesDirFor(id, flow.repoRoot(import.meta.dirname));
  const outDir = join(goldenDir, 'output', `style-${id}-${runName(new Date())}`);
  console.log(`style    ${join(stylesDir, id)}`);
  const checks = await checkStyleFolder(stylesDir, id);
  if (!checks.some((check) => check.status === 'fail'))
    checks.push(...(await preview({ id, stylesDir, outDir, home: join(outDir, 'home') })));
  for (const check of checks)
    console.log(`${check.status.padEnd(4)} ${check.name}: ${check.detail}`);
  return checks.some((check) => check.status === 'fail') ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
