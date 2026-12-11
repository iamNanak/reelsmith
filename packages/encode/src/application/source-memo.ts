import type { EngineError, Result } from '@reelsmith/schema';

/**
 * Per-clip facts worth working out once (the probe, the auto colour sample, the first-frame
 * offset): a draft render asks for them again every few seconds. Keyed by the caller (path
 * plus the analysis' sha256; mcp proves the file still matches before every render).
 */
export interface SourceMemo {
  /** `make`'s result for `key`, made at most once while kept; errors are never kept. */
  once<T>(
    key: string,
    make: () => Promise<Result<T, EngineError>>,
  ): Promise<Result<T, EngineError>>;
}

const DEFAULT_MAX = 8;

/** A memo of at most `max` keys; the least recently used goes first. */
export function createSourceMemo(max = DEFAULT_MAX): SourceMemo {
  const kept = new Map<string, Promise<Result<unknown, EngineError>>>();
  const forget = (key: string, run: Promise<unknown>): void => {
    if (kept.get(key) === run) kept.delete(key);
  };
  const keep = (key: string, run: Promise<Result<unknown, EngineError>>): void => {
    kept.delete(key);
    kept.set(key, run);
    const oldest = kept.keys().next();
    if (kept.size > max && oldest.done !== true) kept.delete(oldest.value);
  };
  return {
    once<T>(key: string, make: () => Promise<Result<T, EngineError>>) {
      const hit = kept.get(key) as Promise<Result<T, EngineError>> | undefined;
      if (hit !== undefined) {
        keep(key, hit);
        return hit;
      }
      const run: Promise<Result<T, EngineError>> = make().then(
        (result) => {
          if (!result.ok) forget(key, run);
          return result;
        },
        (error: unknown) => {
          forget(key, run);
          throw error;
        },
      );
      keep(key, run);
      return run;
    },
  };
}
