import { err, ok, type Result } from '@reelsmith/schema';
import type { StderrCollector } from '../domain/stderr-collector.js';
import type { ProcessError, ProcessExit } from '../ports/process-runner.port.js';

/*
 * Kill escalation and exit classification, shared by every way we run a child (spawn on this
 * thread, spawnFrames through the frame pump). They take a `kill` function and plain exit
 * facts, not a ChildProcess, so both paths get the same timing and the same ProcessError kinds.
 */

/** How long a child gets to exit after SIGTERM before it is sent SIGKILL. */
const KILL_GRACE_MS = 2000;

export type KillChild = (signal: NodeJS.Signals) => void;

export interface AbortWatch {
  readonly aborted: () => boolean;
  readonly dispose: () => void;
}

export interface ExitContext {
  readonly command: string;
  readonly stderr: StderrCollector;
  readonly abort: AbortWatch;
}

/** How the child ended, as plain data (it may have ended on another thread). */
export interface ExitFacts {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  /** The errno code when the program never started, e.g. "ENOENT", "EACCES". */
  readonly spawnErrorCode?: string;
}

/** On abort: SIGTERM at once, then SIGKILL if the child is still alive 2 s later. */
export function watchAbort(kill: KillChild, signal: AbortSignal | undefined): AbortWatch {
  let aborted = false;
  let timer: NodeJS.Timeout | undefined;
  const onAbort = (): void => {
    aborted = true;
    kill('SIGTERM');
    timer = setTimeout(() => {
      kill('SIGKILL');
    }, KILL_GRACE_MS);
  };
  if (signal?.aborted === true) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  return {
    aborted: () => aborted,
    dispose: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

export function exitResult(facts: ExitFacts, ctx: ExitContext): Result<ProcessExit, ProcessError> {
  const stderrTail = ctx.stderr.tail();
  const base = { command: ctx.command, stderrTail };
  if (facts.spawnErrorCode !== undefined) {
    const cause = facts.spawnErrorCode;
    const kind = cause === 'ENOENT' ? 'not-found' : 'not-executable';
    return err({ ...base, kind, cause });
  }
  if (ctx.abort.aborted()) return err({ ...base, kind: 'aborted' });
  if (facts.signal !== null) return err({ ...base, kind: 'signal', signal: facts.signal });
  if (facts.code !== 0) return err({ ...base, kind: 'exit', exitCode: facts.code ?? -1 });
  return ok({ exitCode: 0, stderrTail });
}
