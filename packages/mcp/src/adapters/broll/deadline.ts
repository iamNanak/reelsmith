/**
 * Runs `work` with a signal that aborts when `outer` does or after `ms`. A plain timer, held
 * until the work ends: a timeout signal only reachable through `AbortSignal.any` can be
 * garbage-collected before it fires.
 */
export async function withDeadline<T>(
  outer: AbortSignal | undefined,
  ms: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ms);
  const onAbort = () => {
    controller.abort();
  };
  if (outer?.aborted === true) controller.abort();
  outer?.addEventListener('abort', onAbort, { once: true });
  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}
