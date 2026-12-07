import { engineError, type EngineError } from '@reelsmith/schema';

/** How a run of `reelsmith-vision` failed (the fields of platform's ProcessError we use). */
export interface HelperFailure {
  readonly kind: 'not-found' | 'not-executable' | 'exit' | 'signal' | 'aborted';
  readonly exitCode?: number;
  readonly signal?: string;
  readonly stderrTail: string;
}

const BUILD_HINT =
  'Build it with native/vision/scripts/build-release.sh, or set REELSMITH_VISION_BIN.';
const KILLED_EXIT = 137;
const UNSUPPORTED_OS_EXIT = 3;
const IO_EXIT = 1;

/**
 * Turns a failed helper run into an EngineError (contract: native/vision/README.md).
 * analyze reports every code except ABORTED as a warning and goes on without masks.
 */
export function classifyHelperFailure(failure: HelperFailure, helperPath: string): EngineError {
  if (failure.kind === 'aborted') {
    return engineError('ABORTED', 'Analysis was cancelled.');
  }
  if (failure.kind === 'not-found' || failure.kind === 'not-executable') {
    return engineError(
      'TOOL_MISSING',
      `The person-mask helper was not found at ${helperPath}.`,
      BUILD_HINT,
    );
  }
  if (isQuarantineKill(failure)) {
    return engineError(
      'HELPER_BLOCKED',
      'macOS stopped the person-mask helper at launch (quarantine).',
      `xattr -d com.apple.quarantine ${helperPath}`,
    );
  }
  const detail = helperErrorDetail(failure.stderrTail);
  if (failure.exitCode === UNSUPPORTED_OS_EXIT) {
    return engineError(
      'UNSUPPORTED_OS',
      withDetail('Person masks need macOS 12 or later.', detail),
    );
  }
  const what =
    failure.exitCode === IO_EXIT
      ? 'The person-mask helper hit an input/output failure.'
      : `The person-mask helper failed (${exitLabel(failure)}).`;
  return engineError('MASK_FAILED', withDetail(what, detail));
}

/** Gatekeeper kills a quarantined ad-hoc-signed binary before it prints anything. */
function isQuarantineKill(failure: HelperFailure): boolean {
  const killed = failure.exitCode === KILLED_EXIT || failure.signal === 'SIGKILL';
  return killed && failure.stderrTail.trim() === '';
}

function exitLabel(failure: HelperFailure): string {
  return failure.signal === undefined
    ? `exit ${String(failure.exitCode ?? -1)}`
    : `signal ${failure.signal}`;
}

function withDetail(message: string, detail: string | undefined): string {
  return detail === undefined ? message : `${message} ${detail}`;
}

/** The last `{"event":"error"}` line on stderr, as "CODE: message". */
function helperErrorDetail(stderrTail: string): string | undefined {
  const lines = stderrTail.split('\n').reverse();
  for (const line of lines) {
    const event = parseErrorEvent(line);
    if (event !== undefined) return event;
  }
  return undefined;
}

function parseErrorEvent(line: string): string | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value !== 'object' || value === null) return undefined;
    const { event, code, message } = value as Record<string, unknown>;
    if (event !== 'error') return undefined;
    return `${String(code)}: ${String(message)}`;
  } catch {
    return undefined;
  }
}
