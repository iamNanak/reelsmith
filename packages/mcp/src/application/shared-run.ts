import { engineError, err, type EngineError, type Result } from '@reelsmith/schema';

export const DRAFT_CANCELLED = engineError('ABORTED', 'The draft was cancelled.');
export const DRAFT_REPLACED = engineError('ABORTED', 'A newer draft replaced this one.');

/**
 * One piece of draft work that several callers can wait on. It owns its AbortController: a
 * caller's abort answers only that caller, the work stops when every waiter has left, and
 * `supersede` stops it at once for everyone (latest wins).
 */
export class SharedRun<T> {
  private readonly controller = new AbortController();
  private readonly outcome: Promise<Result<T, EngineError>>;
  private replace: ((result: Result<T, EngineError>) => void) | undefined;
  private waiters = 0;
  private settled = false;

  constructor(
    readonly key: string,
    readonly name: string,
    work: (signal: AbortSignal) => Promise<Result<T, EngineError>>,
  ) {
    const done = work(this.controller.signal).finally(() => {
      this.settled = true;
    });
    const replaced = new Promise<Result<T, EngineError>>((resolve) => {
      this.replace = resolve;
    });
    this.outcome = Promise.race([done, replaced]);
    // A replaced run's work may still throw after every waiter has gone: never unhandled.
    this.outcome.catch(() => undefined);
    done.catch(() => undefined);
  }

  /** Whether the work has finished (ok or not). */
  get finished(): boolean {
    return this.settled;
  }

  /** The work's result for this caller, or ABORTED when the caller's own signal fires first. */
  join(signal: AbortSignal): Promise<Result<T, EngineError>> {
    if (signal.aborted) return Promise.resolve(err(DRAFT_CANCELLED));
    this.waiters += 1;
    return new Promise((resolve) => {
      const leave = (): void => {
        this.leave();
        resolve(err(DRAFT_CANCELLED));
      };
      signal.addEventListener('abort', leave, { once: true });
      void this.outcome.then(
        (result) => {
          signal.removeEventListener('abort', leave);
          resolve(result);
        },
        () => {
          signal.removeEventListener('abort', leave);
          resolve(err(engineError('INTERNAL', 'The draft failed unexpectedly.')));
        },
      );
    });
  }

  /** A newer draft replaces this one: every waiter gets DRAFT_REPLACED and the work stops. */
  supersede(): void {
    this.replace?.(err(DRAFT_REPLACED));
    this.controller.abort();
  }

  private leave(): void {
    this.waiters -= 1;
    if (this.waiters === 0 && !this.settled) this.controller.abort();
  }
}
