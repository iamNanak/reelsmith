import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { BUILTIN_EFFECTS } from './builtin-effects.js';
import { EFFECT_ID, type Effect } from './effect.js';

/**
 * Looks effects up by id. Effects register themselves: each effect folder exports one `Effect`
 * and is listed once in builtin-effects.ts; nothing that applies effects ever switches on an id.
 */
export interface EffectRegistry {
  ids(): string[];
  /** EFFECT_UNKNOWN (with a did-you-mean hint) for an id nobody registered. */
  get(id: string): Result<Effect, EngineError>;
}

function checkEffect(effect: Effect, seen: ReadonlySet<string>): void {
  // A bad id or a duplicate is a bug in the effect's own module, not an expected failure.
  if (!EFFECT_ID.test(effect.id)) throw new Error(`effect id "${effect.id}" is not kebab-case`);
  if (seen.has(effect.id)) throw new Error(`effect "${effect.id}" is registered twice`);
}

export function createEffectRegistry(effects: readonly Effect[] = BUILTIN_EFFECTS): EffectRegistry {
  const byId = new Map<string, Effect>();
  for (const effect of effects) {
    checkEffect(effect, new Set(byId.keys()));
    byId.set(effect.id, effect);
  }
  const ids = () => [...byId.keys()].sort();
  return {
    ids,
    get(id) {
      const effect = byId.get(id);
      if (effect !== undefined) return ok(effect);
      const guess = closestKey(id, ids());
      const hint =
        guess === undefined
          ? `Known effects: ${ids().join(', ') || 'none'}.`
          : `Did you mean \`${guess}\`?`;
      return err(engineError('EFFECT_UNKNOWN', `There is no effect "${id}".`, hint));
    },
  };
}
