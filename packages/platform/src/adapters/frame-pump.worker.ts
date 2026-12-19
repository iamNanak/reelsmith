/*
 * The frame pump: a worker thread that owns a child's stdout, so the child keeps writing while
 * the main thread's event loop is busy (a blocked loop lets a child get only one pipe buffer,
 * about 64 KB, ahead). It cuts stdout into fixed-size frames, each a fresh ArrayBuffer that is
 * transferred (not copied) to the main thread, and stays at most `ahead` frames ahead: one
 * credit from the main thread lets it send one more. Every decision about killing the child
 * and classifying its exit is made on the main thread (frame-channel.ts).
 *
 * Imports only Node built-ins (type imports are erased), and uses only erasable TypeScript, so
 * it runs as .ts under Node's type stripping in tests and as .js from dist.
 */
import { spawn, type SpawnOptions } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';
import type { PumpCommand, PumpMessage } from './frame-channel.js';

export interface PumpJob {
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  readonly frameBytes: number;
  readonly ahead: number;
}

const port = parentPort;
if (port === null) throw new Error('frame-pump.worker runs only as a worker thread');
const job = workerData as PumpJob;

const post = (message: PumpMessage, transfer: ArrayBuffer[] = []): void => {
  port.postMessage(message, transfer);
};

// The same options as the main-thread runner: no shell, no window, stdin closed.
const options: SpawnOptions = {
  stdio: ['ignore', 'pipe', 'pipe'],
  shell: false,
  windowsHide: true,
};
if (job.cwd !== undefined) options.cwd = job.cwd;
if (job.env !== undefined) options.env = job.env;
const child = spawn(job.file, [...job.args], options);
if (child.pid !== undefined) post({ type: 'spawned', pid: child.pid });

let credit = job.ahead;
let frame: Uint8Array | undefined;
let filled = 0;
let index = 0;
/**
 * Output not yet cut because the credits ran out, oldest first. A queue, not one chunk: Node
 * resumes a child's stdout itself when the child exits (child_process flushStdio), so more
 * data can arrive while the pump is paused. It queues behind and the stream is paused again.
 */
const held: Uint8Array[] = [];
let stopped = false;
let exit: Extract<PumpMessage, { type: 'exit' }> | undefined;
let reported = false;

function sendFrame(full: Uint8Array): void {
  const buffer = full.buffer as ArrayBuffer;
  post({ type: 'frame', index, buffer }, [buffer]);
  index += 1;
  credit -= 1;
  frame = undefined;
  filled = 0;
}

/** Cuts frames from the front of `chunk` while credits last; returns the bytes used. */
function cut(chunk: Uint8Array): number {
  let offset = 0;
  while (offset < chunk.length && credit > 0) {
    frame ??= new Uint8Array(new ArrayBuffer(job.frameBytes));
    const take = Math.min(job.frameBytes - filled, chunk.length - offset);
    frame.set(chunk.subarray(offset, offset + take), filled);
    filled += take;
    offset += take;
    if (filled === job.frameBytes) sendFrame(frame);
  }
  return offset;
}

/** Sends what the credits allow, in order; pauses stdout while anything waits. */
function drain(): void {
  while (credit > 0) {
    const chunk = held[0];
    if (chunk === undefined) break;
    const used = cut(chunk);
    if (used < chunk.length) held[0] = chunk.subarray(used);
    else held.shift();
  }
  if (held.length > 0 || credit <= 0) child.stdout?.pause();
}

function feed(chunk: Uint8Array): void {
  held.push(chunk);
  drain();
}

/** The exit goes last, after every frame cut from the child's output. */
function reportExit(): void {
  if (reported || exit === undefined || (held.length > 0 && !stopped)) return;
  reported = true;
  post({ ...exit, partialBytes: filled });
}

function onCredit(): void {
  credit += 1;
  drain();
  resumeIfFree();
  reportExit();
}

function resumeIfFree(): void {
  if (held.length === 0 && credit > 0) child.stdout?.resume();
}

function onKill(signal: NodeJS.Signals): void {
  // Nothing more is wanted: drop what is held and close our end so the child cannot block.
  stopped = true;
  held.length = 0;
  child.kill(signal);
  child.stdout?.destroy();
  reportExit();
}

port.on('message', (command: PumpCommand) => {
  if (command.type === 'credit') onCredit();
  else onKill(command.signal);
});
child.stdout?.on('data', feed);
child.stdout?.on('error', () => undefined);
child.stderr?.on('data', (chunk: Uint8Array) => {
  post({ type: 'stderr', chunk });
});
child.once('error', (error: NodeJS.ErrnoException) => {
  // Without a pid the program never started and 'close' may not follow.
  if (child.pid !== undefined) return;
  exit = {
    type: 'exit',
    code: null,
    signal: null,
    spawnErrorCode: error.code ?? 'UNKNOWN',
    partialBytes: 0,
  };
  reportExit();
});
child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
  if (child.pid === undefined) return;
  exit = { type: 'exit', code, signal, partialBytes: 0 };
  reportExit();
});
