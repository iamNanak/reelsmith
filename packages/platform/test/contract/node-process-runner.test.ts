import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeProcessRunner } from '@reelsmith/platform';

const runner = createNodeProcessRunner();
const text = (data: Uint8Array): string => new TextDecoder().decode(data);
// /bin/sh appears only in tests, to make a child misbehave on purpose.
const sh = (script: string) => ({ file: '/bin/sh', args: ['-c', script] });

describe('createNodeProcessRunner().run', () => {
  it('returns stdout and exit code 0', async () => {
    const result = await runner.run({ file: '/bin/echo', args: ['hello'] });
    expect(result.ok && text(result.value.stdout)).toBe('hello\n');
    expect(result.ok && result.value.exitCode).toBe(0);
  });

  it('maps a non-zero exit to kind "exit" with the code and stderr tail', async () => {
    const result = await runner.run(sh('echo boom >&2; exit 3'));
    expect(result).toMatchObject({
      ok: false,
      error: {
        kind: 'exit',
        exitCode: 3,
        stderrTail: 'boom\n',
        command: "/bin/sh -c 'echo boom >&2; exit 3'",
      },
    });
  });

  it('maps a missing binary to kind "not-found"', async () => {
    const result = await runner.run({ file: '/no/such/reelsmith-binary', args: [] });
    expect(result).toMatchObject({ ok: false, error: { kind: 'not-found' } });
  });

  it('maps a file without execute permission to kind "not-executable"', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reelsmith-platform-'));
    const file = join(dir, 'not-a-program');
    await writeFile(file, '#!/bin/sh\n', { mode: 0o644 });
    const result = await runner.run({ file, args: [] });
    await rm(dir, { recursive: true });
    expect(result).toMatchObject({ ok: false, error: { kind: 'not-executable', cause: 'EACCES' } });
  });

  it('maps death by signal to kind "signal"', async () => {
    const result = await runner.run(sh('kill -KILL $$'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'signal', signal: 'SIGKILL' } });
  });

  it('stops a running child on abort and reports kind "aborted"', async () => {
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => {
      controller.abort();
    }, 50);
    const result = await runner.run({ file: 'sleep', args: ['10'] }, { signal: controller.signal });
    expect(result).toMatchObject({ ok: false, error: { kind: 'aborted' } });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('escalates to SIGKILL when the child ignores SIGTERM', async () => {
    const controller = new AbortController();
    const cmd = sh("trap '' TERM; echo ready; exec sleep 10");
    const started = Date.now();
    const pending = runner.run(cmd, { signal: controller.signal });
    setTimeout(() => {
      controller.abort();
    }, 200);
    const result = await pending;
    expect(result).toMatchObject({ ok: false, error: { kind: 'aborted' } });
    expect(Date.now() - started).toBeGreaterThanOrEqual(2000);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('returns "aborted" without starting when the signal is already aborted', async () => {
    const result = await runner.run(
      { file: '/bin/echo', args: ['x'] },
      { signal: AbortSignal.abort() },
    );
    expect(result).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  });

  it('streams stderr lines to onStderrLine', async () => {
    const lines: string[] = [];
    await runner.run(sh("printf 'one\\ntwo\\rthree\\n' >&2"), {
      onStderrLine: (l) => lines.push(l),
    });
    expect(lines).toEqual(['one', 'two', 'three']);
  });

  it('keeps only the last 64 KB of stderr', async () => {
    const result = await runner.run(sh("head -c 100000 /dev/zero | tr '\\0' x >&2; exit 1"));
    expect(!result.ok && result.error.stderrTail.length).toBe(64 * 1024);
  });

  it('buffers large stdout (10 MB)', async () => {
    const size = 10 * 1024 * 1024;
    const result = await runner.run({ file: 'head', args: ['-c', String(size), '/dev/zero'] });
    expect(result.ok && result.value.stdout.length).toBe(size);
  });

  it('runs in the given cwd with the given env', async () => {
    const result = await runner.run({
      ...sh('printf "%s %s" "$PWD" "$REELSMITH_TEST"'),
      cwd: '/',
      env: { REELSMITH_TEST: 'yes' },
    });
    expect(result.ok && text(result.value.stdout)).toBe('/ yes');
  });
});

describe('arguments with spaces and non-ASCII', () => {
  const name = 'clip é 日本';
  let dir = '';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'reelsmith-platform-'));
    await writeFile(join(dir, `${name}.txt`), 'inside');
  });
  afterAll(async () => {
    await rm(dir, { recursive: true });
  });

  it('passes the argument through untouched', async () => {
    const result = await runner.run({ file: '/bin/echo', args: [name, '$HOME', ';', '*'] });
    expect(result.ok && text(result.value.stdout)).toBe(`${name} $HOME ; *\n`);
  });

  it('opens a file whose path has spaces and non-ASCII', async () => {
    const result = await runner.run({ file: 'cat', args: [join(dir, `${name}.txt`)] });
    expect(result.ok && text(result.value.stdout)).toBe('inside');
  });
});
