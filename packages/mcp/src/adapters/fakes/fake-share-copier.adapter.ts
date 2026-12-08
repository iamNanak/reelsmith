import { ok } from '@reelsmith/schema';
import type { ShareCopier, ShareOutcome } from '../../ports/share-copier.port.js';

/**
 * Fake mode's share copier: by default every reel is small enough to share as is. Tests pass
 * `decide` to make a copy (the fake writes no file) or to skip with a warning.
 */
export function createFakeShareCopier(
  decide: (reelPath: string, sharePath: string) => ShareOutcome = () => ({ kind: 'not-needed' }),
): ShareCopier & { readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    make: (req) => {
      calls.push(req.reelPath);
      return Promise.resolve(ok(decide(req.reelPath, req.sharePath)));
    },
  };
}
