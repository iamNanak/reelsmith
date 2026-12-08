import { ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ShareCopier, ShareCopyRequest } from '../../ports/share-copier.port.js';

type EncodeShareResult =
  | { readonly kind: 'not-needed' }
  | { readonly kind: 'made'; readonly path: string }
  | {
      readonly kind: 'skipped';
      readonly warning: { readonly code: string; readonly message: string; readonly hint: string };
    };

/** The slice of @reelsmith/encode's `Encode` this adapter uses. */
export interface ShareEngine {
  makeShareCopy(req: ShareCopyRequest): Promise<Result<EncodeShareResult, EngineError>>;
}

/** ShareCopier on encode's `makeShareCopy`; encode's warning becomes a render warning. */
export function createRealShareCopier(engine: ShareEngine): ShareCopier {
  return {
    make: async (req) => {
      const made = await engine.makeShareCopy(req);
      if (!made.ok) return made;
      const outcome = made.value;
      if (outcome.kind !== 'skipped') return ok(outcome);
      const { code, message, hint } = outcome.warning;
      return ok({ kind: 'skipped', issue: { severity: 'warning', code, path: '', message, hint } });
    },
  };
}
