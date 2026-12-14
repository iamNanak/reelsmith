/** A scripted ProcessRunner standing in for yt-dlp in the adapter tests. */
import { Readable } from 'node:stream';
import type {
  Command,
  ProcessError,
  ProcessExit,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
} from '@reelsmith/platform';
import { err, ok, type Result } from '@reelsmith/schema';

export const URL = 'https://www.youtube.com/watch?v=dY7Gt90_O98';
export const text = (s: string) => new TextEncoder().encode(s);

export interface Script {
  run?: (cmd: Command) => Result<ProcessOutput, ProcessError>;
  lines?: string[];
  chunks?: string[];
  streamError?: Error;
  spawnThrows?: boolean;
  exit?: Result<ProcessExit, ProcessError>;
}

export function fakeRunner(script: Script): { runner: ProcessRunner; ran: Command[] } {
  const ran: Command[] = [];
  const runner: ProcessRunner = {
    run: (cmd) => {
      ran.push(cmd);
      const out =
        script.run?.(cmd) ?? ok({ exitCode: 0, stdout: text('2026.12.12\n'), stderrTail: '' });
      return Promise.resolve(out);
    },
    spawn: (cmd): RunningProcess => {
      ran.push(cmd);
      if (script.spawnThrows === true) throw new Error('spawn failed');
      const stdout =
        script.streamError === undefined
          ? Readable.from(script.chunks ?? [(script.lines ?? []).map((l) => `${l}\n`).join('')])
          : new Readable({
              read() {
                this.destroy(script.streamError);
              },
            });
      return {
        stdin: null,
        stdout,
        done: () => Promise.resolve(script.exit ?? ok({ exitCode: 0, stderrTail: '' })),
      };
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  return { runner, ran };
}

export const find = (have: string[]) => (name: string) =>
  Promise.resolve(have.includes(name) ? `/bin/${name}` : undefined);
export const ALL = ['yt-dlp', 'ffmpeg', 'deno'];
export const exitErr = (stderrTail: string): Result<never, ProcessError> =>
  err({ kind: 'exit', command: 'yt-dlp', exitCode: 1, stderrTail });
export const req = { url: URL, videoId: 'dY7Gt90_O98', folder: '/w/dl' };
export const listed = (names: string[]) => () => Promise.resolve(names);
/** By default the folder holds the merged file, as after a real download. */
export const SAVED = { listDir: listed(['dY7Gt90_O98.mp4']) };
