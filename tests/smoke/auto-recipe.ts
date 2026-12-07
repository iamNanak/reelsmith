// The automatic recipe the smoke uses: accept the suggested cuts, caption everything, and
// feature the longest word that survives the cuts. resolveRecipe turns it into a plan.
import type { Analysis, TranscriptWord } from '@reelsmith/schema';
import { RecipeSchema, type Recipe } from '../golden/harness/recipe.js';
import { normaliseWord } from '../golden/harness/normalise-text.js';

export interface FeaturedWord {
  readonly index: number;
  readonly text: string;
  /** 1 for the first time this word is said, 2 for the second, ... */
  readonly nth: number;
}

function survivesCuts(word: TranscriptWord, analysis: Analysis): boolean {
  return !analysis.suggestedCuts.some(
    (cut) => cut.range.startMs < word.range.endMs && word.range.startMs < cut.range.endMs,
  );
}

/** The longest kept, non-filler word (the first one on ties), with its occurrence number. */
export function longestKeptWord(analysis: Analysis): FeaturedWord | undefined {
  const words = analysis.transcript.words;
  let best: TranscriptWord | undefined;
  for (const word of words) {
    const length = normaliseWord(word.text).length;
    const better = best === undefined || length > normaliseWord(best.text).length;
    if (!word.filler && length > 0 && better && survivesCuts(word, analysis)) best = word;
  }
  if (best === undefined) return undefined;
  const text = normaliseWord(best.text);
  const nth = words.slice(0, best.i + 1).filter((word) => normaliseWord(word.text) === text).length;
  return { index: best.i, text, nth };
}

export function autoRecipe(analysis: Analysis, style: string): Recipe {
  const featured = longestKeptWord(analysis);
  return RecipeSchema.parse({
    clip: analysis.media.path,
    style,
    canvases: ['9:16'],
    cuts: 'suggested',
    featured: featured === undefined ? [] : [{ id: 'f-1', text: featured.text, nth: featured.nth }],
  });
}
