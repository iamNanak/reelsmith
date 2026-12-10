import {
  applyReplacements,
  buildTimeline,
  replaceRuleKey,
  type Analysis,
  type EditPlan,
} from '@reelsmith/schema';
import { brandReplaceRules, type BrandRule, type BrandTerm } from './brand-terms.js';

const MAX_RULES = 50;

/**
 * Seeds `captions.replace` with the user's brand vocabulary for the words this plan keeps.
 * The agent's own rules and per-word overrides win: words they already cover get no brand
 * rule, and the plan's limit of 50 rules is kept.
 */
export function withBrandTerms(req: {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly terms: readonly BrandTerm[];
}): { plan: EditPlan; added: BrandRule[] } {
  const { plan, analysis } = req;
  if (req.terms.length === 0) return { plan, added: [] };
  const overridden = new Set(plan.captions.overrides.map((o) => o.word));
  const kept = buildTimeline(plan, analysis).words.map((word) => {
    const said = analysis.transcript.words[word.i];
    return { i: word.i, text: said?.text ?? word.text, confidence: said?.confidence ?? 1 };
  });
  const replaced = new Set(
    applyReplacements({ words: kept, rules: plan.captions.replace, overridden }).flatMap(
      (span) => span.words,
    ),
  );
  const free = kept.filter((word) => !overridden.has(word.i) && !replaced.has(word.i));
  const room = Math.max(0, MAX_RULES - plan.captions.replace.length);
  const taken = new Set(plan.captions.replace.map((rule) => replaceRuleKey(rule.from)));
  const added = brandReplaceRules({ words: free, terms: req.terms })
    .filter((rule) => !taken.has(replaceRuleKey(rule.from)))
    .slice(0, room);
  if (added.length === 0) return { plan, added };
  const captions = { ...plan.captions, replace: [...plan.captions.replace, ...added] };
  return { plan: { ...plan, captions }, added };
}
