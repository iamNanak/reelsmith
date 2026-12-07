import { describe, expect, it } from 'vitest';
import type { RunningProcess } from '@reelsmith/platform';
import { createNodeProcessRunner } from '@reelsmith/platform';

const runner = createNodeProcessRunner();
// Node itself is the portable child: the same script runs on macOS, Linux and Windows.
const node = (script: string) => ({ file: process.execPath, args: ['-e', script] });

/** Writes `total` bytes in `chunk`-sized pieces, waiting for 'drain' whenever write() says so. */
async function writeWithBackpressure(stdin: NodeJS.WritableStream, total: number, chunk: number) {
  let waits = 0;
  const piece = new Uint8Array(chunk).fill(7);
  for (let sent = 0; sent < total; sent += chunk) {
    if (!stdin.write(piece)) {
      waits += 1;
      await new Promise<void>((resolve) => stdin.once('drain', resolve));
    }
  }
  stdin.end();
  return waits;
}

async function countBytes(proc: RunningProcess): Promise<number> {
  let received = 0;
  for await (const data of proc.stdout) received += (data as Uint8Array).length;
  return received;
}

describe('createNodeProcessRunner().spawn', () => {
  it('streams stdin to stdout through cat with backpressure', async () => {
    const proc = runner.spawn({ file: 'cat', args: [] }, { stdin: 'pipe' });
    if (proc.stdin === null) throw new Error('stdin should be piped');
    const total = 32 * 1024 * 1024;
    const [waits, received] = await Promise.all([
      writeWithBackpressure(proc.stdin, total, 1024 * 1024),
      countBytes(proc),
    ]);
    expect(received).toBe(total);
    expect(waits).toBeGreaterThan(0);
    expect(await proc.done()).toEqual({ ok: true, value: { exitCode: 0, stderrTail: '' } });
  });

  it('has no stdin by default', async () => {
    const proc = runner.spawn(node('process.stdout.write("hi\\n")'));
    expect(proc.stdin).toBeNull();
    expect(await countBytes(proc)).toBe(3);
    expect((await proc.done()).ok).toBe(true);
  });

  it('reports a missing binary through done()', async () => {
    const proc = runner.spawn({ file: 'reelsmith-no-such-binary', args: [] });
    expect(await proc.done()).toMatchObject({ ok: false, error: { kind: 'not-found' } });
  });

  it('reports a non-zero exit through done()', async () => {
    const proc = runner.spawn(node('process.exitCode = 4'));
    proc.stdout.resume();
    expect(await proc.done()).toMatchObject({ ok: false, error: { kind: 'exit', exitCode: 4 } });
  });

  it('aborts a streaming child', async () => {
    const controller = new AbortController();
    const proc = runner.spawn(
      { file: 'cat', args: [] },
      { stdin: 'pipe', signal: controller.signal },
    );
    proc.stdout.resume();
    controller.abort();
    expect(await proc.done()).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  });

  it('does not crash when the child exits while stdin is still being written', async () => {
    const proc = runner.spawn(node(''), { stdin: 'pipe' });
    proc.stdout.resume();
    const result = await proc.done();
    proc.stdin?.write(new Uint8Array(1024));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.ok).toBe(true);
  });
});
