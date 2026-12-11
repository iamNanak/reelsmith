import { engineError, err, type EngineError, type Result } from '@reelsmith/schema';

/**
 * Per-clip facts worth working out once (the probe, the auto colour sample, the first-frame
 * offset): a draft render asks for them again every few seconds. Keyed by the caller (path
 * plus the analysis' sha256; mcp proves the file still matches before every render).
 *
 * The memo lives as long as the Encode, so a full render and Studio drafts may wait on the
 * same run. That run never carries a caller's signal: each caller races its own signal, and
 * the run itself is stopped only when every caller waiting on it has given up.
 */
export interface SourceMemo {
  /**
   * `make`'s result for `key`, made at most once while kept; errors are never kept. `signal`
   * aborting answers only this caller with ABORTED; `make` gets the run's own signal.
   */
  once<T>(
    key: string,
    make: (signal: AbortSignal) => Promise<Result<T, EngineError>>,
    signal?: AbortSignal,
  ): Promise<Result<T, EngineError>>;
}

/** About 4 keys per clip (probe, colour, clip offset, mask offset): the last 2 clips. */
const DEFAULT_MAX = 8;

interface Entry {
  readonly run: Promise<Result<unknown, EngineError>>;
  /** Aborts `run` once no caller is waiting any more. */
  readonly stop: AbortController;
  waiters: number;
  settled: boolean;
}

const aborted = (): EngineError => engineError('ABORTED', 'The encode was cancelled.');

/** One caller's view of a run: the run's result, or ABORTED as soon as its own signal fires. */
function join<T>(
  entry: Entry,
  signal: AbortSignal | undefined,
  gaveUp: () => void,
): Promise<Result<T, EngineError>> {
  entry.waiters += 1;
  const run = entry.run as Promise<Result<T, EngineError>>;
  if (signal === undefined) return run;
  return new Promise((resolve, reject) => {
    const leave = (): void => {
      entry.waiters -= 1;
      if (entry.waiters === 0 && !entry.settled) gaveUp();
      resolve(err(aborted()));
    };
    if (signal.aborted) {
      leave();
      return;
    }
    signal.addEventListener('abort', leave, { once: true });
    run.then(
      (result) => {
        signal.removeEventListener('abort', leave);
        resolve(result);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', leave);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Starts `make` on its own signal; `settled` hears whether the result may be kept. */
function startRun(
  make: (signal: AbortSignal) => Promise<Result<unknown, EngineError>>,
  settled: (entry: Entry, keepIt: boolean) => void,
): Entry {
  const stop = new AbortController();
  const entry: Entry = { run: make(stop.signal), stop, waiters: 0, settled: false };
  const settle = (keepIt: boolean): void => {
    entry.settled = true;
    settled(entry, keepIt);
  };
  entry.run.then(
    (result) => {
      settle(result.ok);
    },
    () => {
      settle(false);
    },
  );
  return entry;
}

/** A memo of at most `max` keys; the least recently used goes first. */
export function createSourceMemo(max = DEFAULT_MAX): SourceMemo {
  const kept = new Map<string, Entry>();
  const forget = (key: string, entry: Entry): void => {
    if (kept.get(key) === entry) kept.delete(key);
  };
  const keep = (key: string, entry: Entry): void => {
    kept.delete(key);
    kept.set(key, entry);
    const oldest = kept.keys().next();
    if (kept.size > max && oldest.done !== true) kept.delete(oldest.value);
  };
  const start = (
    key: string,
    make: (signal: AbortSignal) => Promise<Result<unknown, EngineError>>,
  ) =>
    startRun(make, (entry, keepIt) => {
      if (!keepIt) forget(key, entry);
    });
  return {
    once<T>(
      key: string,
      make: (signal: AbortSignal) => Promise<Result<T, EngineError>>,
      signal?: AbortSignal,
    ) {
      const entry = kept.get(key) ?? start(key, make);
      keep(key, entry);
      return join<T>(entry, signal, () => {
        forget(key, entry); // a run every caller gave up on is never kept
        entry.stop.abort();
      });
    },
  };
}
