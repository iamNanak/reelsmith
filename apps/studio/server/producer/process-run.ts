// Runs a binary and collects its output (FFmpeg, ffprobe, yt-dlp), and finds one on PATH.
import { spawn } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

export interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ProcessPort {
  run(command: string, args: readonly string[]): Promise<RunResult>;
  /** The binary's full path when it is on PATH; never installs anything. */
  which(name: string): Promise<string | undefined>;
}

const MAX_OUTPUT = 2_000_000;

function collect(stream: NodeJS.ReadableStream | null, into: string[]): void {
  let size = 0;
  stream?.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size < MAX_OUTPUT) into.push(chunk.toString('utf8'));
  });
}

function run(command: string, args: readonly string[]): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: string[] = [];
    const err: string[] = [];
    collect(child.stdout, out);
    collect(child.stderr, err);
    child.on('error', (error) => {
      resolve({ code: -1, stdout: '', stderr: error.message });
    });
    child.on('close', (code) => {
      resolve({ code: code ?? -1, stdout: out.join(''), stderr: err.join('') });
    });
  });
}

async function which(name: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of (env['PATH'] ?? '').split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const full = join(dir, name + ext);
      try {
        await access(full, constants.X_OK);
        return full;
      } catch {
        // not in this folder
      }
    }
  }
  return undefined;
}

export function createProcessPort(env: NodeJS.ProcessEnv = process.env): ProcessPort {
  return { run, which: (name) => which(name, env) };
}
