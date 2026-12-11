// The B-roll part of a golden recipe (decision 0014, Part A): each picture is a golden fixture id
// and its words are written by text, so the recipe survives re-transcription.
import {
  BrollLayoutSchema,
  err,
  IdSchema,
  ok,
  type BrollItem,
  type Result,
  type TranscriptWord,
} from '@reelsmith/schema';
import { join } from 'node:path';
import { z } from 'zod';
import { BROLL_FIXTURE_IDS } from './broll-fixtures.js';
import { PhraseRefSchema } from './recipe-hook.js';
import { findPhrase } from './recipe-words.js';

export const RecipeBrollSchema = z.strictObject({
  id: IdSchema,
  /** The window runs from the first word of `from` to the last word of `to`. */
  from: PhraseRefSchema,
  to: PhraseRefSchema,
  asset: z.enum(BROLL_FIXTURE_IDS),
  layout: BrollLayoutSchema,
  focus: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
  position: z.enum(['auto', 'upper', 'lower']).optional(),
  /** Where a video clip starts, in its own time (ms). */
  trimStartMs: z.number().int().nonnegative().optional(),
  transition: IdSchema.optional(),
  sound: IdSchema.optional(),
});

export type RecipeBroll = z.output<typeof RecipeBrollSchema>;

export interface BrollContext {
  readonly words: readonly TranscriptWord[];
  /** Where the generated fixtures are (absolute). */
  readonly brollDir: string | undefined;
}

function resolveOne(item: RecipeBroll, ctx: BrollContext, dir: string): Result<BrollItem, string> {
  const from = findPhrase(ctx.words, item.from);
  if (!from.ok) return err(from.error);
  const to = findPhrase(ctx.words, item.to);
  if (!to.ok) return err(to.error);
  return ok({
    id: item.id,
    path: join(dir, item.asset),
    anchor: { startWord: from.value.startWord, endWord: to.value.endWord },
    layout: item.layout,
    ...(item.focus === undefined ? {} : { focus: item.focus }),
    ...(item.position === undefined ? {} : { position: item.position }),
    ...(item.trimStartMs === undefined ? {} : { trimStartMs: item.trimStartMs }),
    ...(item.transition === undefined ? {} : { transition: item.transition }),
    ...(item.sound === undefined ? {} : { sound: item.sound }),
  });
}

/** The plan's `broll` list, or every lookup error. Undefined when the recipe has none. */
export function resolveBroll(
  items: readonly RecipeBroll[] | undefined,
  ctx: BrollContext,
): Result<BrollItem[] | undefined, string[]> {
  if (items === undefined) return ok(undefined);
  if (ctx.brollDir === undefined)
    return err(['recipe has broll but no brollDir was given (the run makes the pictures there)']);
  const { brollDir } = ctx;
  const results = items.map((item) => resolveOne(item, ctx, brollDir));
  const errors = results.flatMap((result) => (result.ok ? [] : [result.error]));
  if (errors.length > 0) return err(errors);
  return ok(results.flatMap((result) => (result.ok ? [result.value] : [])));
}

/** The items whose words all end before `trimToMs` (the short determinism recipe drops the rest). */
export function brollBefore(
  items: readonly RecipeBroll[] | undefined,
  ctx: { readonly words: readonly TranscriptWord[]; readonly trimToMs: number },
): RecipeBroll[] | undefined {
  if (items === undefined) return undefined;
  return items.filter((item) => {
    const to = findPhrase(ctx.words, item.to);
    return to.ok && (ctx.words[to.value.endWord]?.range.endMs ?? Infinity) <= ctx.trimToMs;
  });
}
