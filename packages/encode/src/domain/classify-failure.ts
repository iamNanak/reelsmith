import { engineError, type EngineError } from '@reelsmith/schema';

/** The parts of a failed ffmpeg/ffprobe run the classifier needs (a ProcessError fits). */
export interface FfmpegFailure {
  readonly kind: 'not-found' | 'not-executable' | 'exit' | 'signal' | 'aborted';
  readonly stderrTail: string;
}

interface Rule {
  readonly pattern: RegExp;
  readonly error: (match: RegExpMatchArray) => EngineError;
}

/** Checked in order: the first match wins, so the most specific causes come first. */
const RULES: readonly Rule[] = [
  {
    pattern: /No space left on device|ENOSPC/,
    error: () =>
      engineError(
        'DISK_FULL',
        'The disk filled up while writing the video.',
        'Free some disk space (a 60 s reel needs about 200 MB) and render again.',
      ),
  },
  {
    pattern: /Cannot create compression session: (-?\d+)/,
    error: (m) =>
      engineError(
        'ENCODER_UNAVAILABLE',
        `The Mac's hardware video encoder refused to start (VideoToolbox ${m[1] ?? '?'}).`,
        'Close apps that may be using it (screen recorders, video calls, other exports) and try again.',
      ),
  },
  {
    pattern:
      /Invalid data found when processing input|moov atom not found|File ended prematurely|Invalid NAL unit|corrupt/i,
    error: () =>
      engineError(
        'INPUT_CORRUPT',
        'The clip could not be read; it looks damaged or incomplete.',
        'Re-export or re-download the clip, then analyze it again.',
      ),
  },
  {
    pattern: /No such file or directory/,
    error: () =>
      engineError(
        'CLIP_NOT_FOUND',
        'A file the encoder needed was not found.',
        'Check the clip path.',
      ),
  },
  {
    pattern: /Permission denied/,
    error: () =>
      engineError(
        'OUTPUT_NOT_WRITABLE',
        'The encoder was not allowed to read or write a file.',
        'Check folder permissions for the output folder.',
      ),
  },
];

const NOISE = /^(Conversion failed!|Exiting normally.*|)$/;

function lastUsefulLine(stderrTail: string): string {
  const lines = stderrTail.split('\n').map((line) => line.trim());
  return lines.filter((line) => !NOISE.test(line)).at(-1) ?? 'no error output';
}

function processFailure(failure: FfmpegFailure): EngineError | undefined {
  switch (failure.kind) {
    case 'not-found':
    case 'not-executable':
      return engineError(
        'TOOL_MISSING',
        'ffmpeg is not installed or cannot run.',
        'brew install ffmpeg',
      );
    case 'aborted':
      return engineError('ABORTED', 'The encode was cancelled.');
    default:
      return undefined;
  }
}

/** Turns a failed ffmpeg run into an EngineError an agent or a person can act on. */
export function classifyFfmpegFailure(failure: FfmpegFailure): EngineError {
  const fromProcess = processFailure(failure);
  if (fromProcess !== undefined) return fromProcess;
  for (const rule of RULES) {
    const match = failure.stderrTail.match(rule.pattern);
    if (match !== null) return rule.error(match);
  }
  const how = failure.kind === 'signal' ? 'was killed' : 'failed';
  return engineError(
    'ENCODE_FAILED',
    `ffmpeg ${how}: ${lastUsefulLine(failure.stderrTail)}`,
    'Run the render again; if it keeps failing, report it with the clip details.',
  );
}
