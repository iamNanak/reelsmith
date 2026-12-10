// Determinism: render one short plan twice (the second with force) and compare decoded frame
// md5s. Decoded frames, not MP4 bytes: the container differs run to run even when every frame
// is identical (seen on talking-head-01: different file sha256, identical framemd5).
import type { Analysis } from '@reelsmith/schema';
import { checkDeterminism } from '../harness/checks/frame-hashes.js';
import { verdict, type CheckResult } from '../harness/checks/check-result.js';
import { findPhrase } from '../harness/recipe-words.js';
import { hookUntilMs } from '../harness/recipe-hook.js';
import { brollBefore } from '../harness/recipe-broll.js';
import type { Recipe } from '../harness/recipe.js';
import { planRecipe, renderPlan } from '../../smoke/flow.js';
import type { SmokeClient } from '../../smoke/smoke-client.js';
import { frameHashes } from './measure.js';

/** At least this much reel after the last featured word, so its cue plays out. */
const TAIL_MS = 1000;
const MIN_TRIM_MS = 3000;

/** The recipe trimmed just past its last featured word (or hook), at a gap between two words. */
export function shortRecipe(recipe: Recipe, analysis: Analysis): Recipe {
  const { words } = analysis.transcript;
  const ends = recipe.featured.flatMap((ref) => {
    const found = findPhrase(words, ref);
    return found.ok ? [words[found.value.endWord]?.range.endMs ?? 0] : [];
  });
  const hookEnd = hookUntilMs(recipe.hook, words);
  if (hookEnd !== undefined) ends.push(hookEnd);
  const target = Math.max(MIN_TRIM_MS, ...ends.map((end) => end + TAIL_MS));
  const trimToMs = trimPoint(words, target) ?? analysis.media.durationMs;
  if (trimToMs >= analysis.media.durationMs) return recipe;
  const broll = brollBefore(recipe.broll, { words, trimToMs });
  return { ...recipe, trimToMs, ...(broll === undefined ? {} : { broll }) };
}

/**
 * The middle of the first silence at or after `targetMs`: between the word before the next
 * word to start and that word. A word still being spoken at `targetMs` is never split.
 */
export function trimPoint(
  words: readonly { range: { startMs: number; endMs: number } }[],
  targetMs: number,
): number | undefined {
  const index = words.findIndex((word) => word.range.startMs >= targetMs);
  const next = words[index];
  if (next === undefined) return undefined;
  const gapStart = Math.max(targetMs, words[index - 1]?.range.endMs ?? 0);
  return Math.round((gapStart + next.range.startMs) / 2);
}

async function hashesOf(file: string): Promise<string[]> {
  const hashes = await frameHashes(file);
  if (!hashes.ok) throw new Error(hashes.error);
  return hashes.value;
}

export async function renderTwice(
  client: SmokeClient,
  req: { analysis: Analysis; recipe: Recipe; brollDir?: string },
): Promise<CheckResult> {
  try {
    const planned = await planRecipe(client, {
      analysis: req.analysis,
      recipe: shortRecipe(req.recipe, req.analysis),
      ...(req.brollDir === undefined ? {} : { brollDir: req.brollDir }),
    });
    const first = await renderPlan(client, planned.planId);
    const second = await renderPlan(client, planned.planId, true);
    return checkDeterminism(await hashesOf(first.outputPath), await hashesOf(second.outputPath));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return verdict('determinism', { pass: false, detail });
  }
}
