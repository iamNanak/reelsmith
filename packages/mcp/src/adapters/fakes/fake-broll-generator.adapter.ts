import { engineError, err, ok } from '@reelsmith/schema';
import type { BrollGenerator } from '../../ports/broll-generator.port.js';

const FAKE_USD = { metaphor: 0, still: 0.05, video: 1 } as const;

/** Deterministic costs and a fixed path; refuses a call whose cost was not approved. */
export function createFakeBrollGenerator(): BrollGenerator {
  const estimate: BrollGenerator['estimate'] = (req) => ({
    provider: 'fake',
    model: `fake-${req.step}`,
    usd: FAKE_USD[req.step],
    note: 'fake: no call is made',
  });
  return {
    estimate,
    generate(req) {
      if (req.approvedCostUsd < estimate(req).usd)
        return Promise.resolve(
          err(engineError('GENERATION_NOT_APPROVED', 'The cost shown was not approved.')),
        );
      return Promise.resolve(ok({ path: `/fake/generated/${req.step}.png` }));
    },
  };
}
