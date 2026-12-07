import type {
  Command,
  ProcessError,
  ProcessExit,
  ProcessRunner,
  RunningProcess,
} from '@reelsmith/platform';
import type { Result } from '@reelsmith/schema';

type Exit = Result<ProcessExit, ProcessError>;

/** Starts an in-process middle stage (an ONNX model) that behaves like a helper process. */
type StageStarter = (opts: { readonly signal: AbortSignal }) => RunningProcess;

export interface PipelineSpec {
  readonly runner: ProcessRunner;
  readonly decode: Command;
  /** A helper binary (Apple Vision), or an in-process stage (ONNX). */
  readonly segment: Command | StageStarter;
  readonly encode: Command;
  readonly signal?: AbortSignal;
  /** Each stderr line of the helper (JSON events). */
  readonly onHelperLine?: (line: string) => void;
}

export interface PipelineOutcome {
  readonly decode: Exit;
  readonly segment: Exit;
  readonly encode: Exit;
  /** The caller's signal fired (as opposed to a sibling failure stopping the rest). */
  readonly cancelled: boolean;
}

/**
 * decode | segment | encode, joined with Node stream pipes so frames never pass through our
 * own code. When any process fails, or the caller aborts, all three are stopped (platform sends
 * SIGTERM, then SIGKILL); the ones stopped that way report kind 'aborted'.
 */
export async function runMaskPipeline(spec: PipelineSpec): Promise<PipelineOutcome> {
  const stop = new AbortController();
  const relay = () => {
    stop.abort();
  };
  if (spec.signal?.aborted === true) stop.abort();
  spec.signal?.addEventListener('abort', relay, { once: true });
  const { runner } = spec;
  const decoder = runner.spawn(spec.decode, { signal: stop.signal });
  const helper =
    typeof spec.segment === 'function'
      ? spec.segment({ signal: stop.signal })
      : runner.spawn(spec.segment, {
          signal: stop.signal,
          stdin: 'pipe',
          ...(spec.onHelperLine ? { onStderrLine: spec.onHelperLine } : {}),
        });
  const encoder = runner.spawn(spec.encode, { signal: stop.signal, stdin: 'pipe' });
  link(decoder, helper);
  link(helper, encoder);
  const watch = async (proc: RunningProcess): Promise<Exit> => {
    const exit = await proc.done();
    if (!exit.ok) stop.abort();
    return exit;
  };
  const [decode, segment, encode] = await Promise.all([
    watch(decoder),
    watch(helper),
    watch(encoder),
  ]);
  spec.signal?.removeEventListener('abort', relay);
  return { decode, segment, encode, cancelled: spec.signal?.aborted === true };
}

/**
 * Pipes one process's stdout into the next one's stdin (with back-pressure). When the reader
 * goes away, the rest of the output is drained and dropped, so the writer is never left blocked
 * on a full pipe (ffmpeg stuck in write() ignores SIGTERM until the 2 s SIGKILL).
 */
function link(from: RunningProcess, to: RunningProcess): void {
  const drain = (): void => {
    from.stdout.unpipe();
    from.stdout.resume();
  };
  if (to.stdin === null) {
    drain();
    return;
  }
  to.stdin.once('close', drain);
  to.stdin.once('error', drain);
  from.stdout.pipe(to.stdin);
}
