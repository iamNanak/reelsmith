import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeProcessRunner } from '@reelsmith/platform';

const runner = createNodeProcessRunner();
const text = (data: Uint8Array): string => new TextDecoder().decode(data);
// /bin/sh appears only in tests, to make a child misbehave on purpose (POSIX-only cases).
const sh = (script: string) => ({ file: '/bin/sh', args: ['-c', script] });
// Node itself is the portable child: the same script runs on macOS, Linux and Windows.
const node = (script: string, ...args: string[]) => ({
  file: process.execPath,
  args: ['-e', script, ...args],
});
const WINDOWS = process.platform === 'win32';

describe('createNodeProcessRunner().run', () => {
  it('returns stdout and exit code 0', async () => {
    const result = await runner.run(node('process.stdout.write("hello\\n")'));
    expect(result.ok && text(result.value.stdout)).toBe('hello\n');
    expect(result.ok && result.value.exitCode).toBe(0);
  });

  it('maps a non-zero exit to kind "exit" with the code and stderr tail', async () => {
    const script = 'process.stderr.write("boom\\n"); process.exitCode = 3';
    const result = await runner.run(node(script));
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'exit', exitCode: 3, stderrTail: 'boom\n' },
    });
    expect(!result.ok && result.error.command).toContain(`-e '${script}'`);
  });

  it('maps a missing binary to kind "not-found"', async () => {
    const result = await runner.run({ file: '/no/such/reelsmith-binary', args: [] });
    expect(result).toMatchObject({ ok: false, error: { kind: 'not-found' } });
  });

  // Windows has no execute permission bit: any file can be started (and fails differently).
  it.skipIf(WINDOWS)(
    'maps a file without execute permission to kind "not-executable"',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'reelsmith-platform-'));
      const file = join(dir, 'not-a-program');
      await writeFile(file, '#!/bin/sh\n', { mode: 0o644 });
      const result = await runner.run({ file, args: [] });
      await rm(dir, { recursive: true });
      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'not-executable', cause: 'EACCES' },
      });
    },
  );

  // Windows has no POSIX signals: a killed child just exits with a code.
  it.skipIf(WINDOWS)('maps death by signal to kind "signal"', async () => {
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

  // On Windows kill() always ends the child at once; there is no SIGTERM to ignore.
  it.skipIf(WINDOWS)('escalates to SIGKILL when the child ignores SIGTERM', async () => {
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
    const result = await runner.run(node('process.stdout.write("x")'), {
      signal: AbortSignal.abort(),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  });

  it('streams stderr lines to onStderrLine', async () => {
    const lines: string[] = [];
    await runner.run(node('process.stderr.write("one\\ntwo\\rthree\\n")'), {
      onStderrLine: (l) => lines.push(l),
    });
    expect(lines).toEqual(['one', 'two', 'three']);
  });

  it('keeps only the last 64 KB of stderr', async () => {
    const result = await runner.run(
      node('process.stderr.write("x".repeat(100000)); process.exitCode = 1'),
    );
    expect(!result.ok && result.error.stderrTail.length).toBe(64 * 1024);
  });

  it('buffers large stdout (10 MB)', async () => {
    const size = 10 * 1024 * 1024;
    const result = await runner.run({ file: 'head', args: ['-c', String(size), '/dev/zero'] });
    expect(result.ok && result.value.stdout.length).toBe(size);
  });

  it('runs in the given cwd with the given env', async () => {
    const root = parse(process.cwd()).root;
    // Windows programs need SystemRoot; it is passed on only where it exists.
    const systemRoot = process.env.SystemRoot;
    const result = await runner.run({
      ...node('process.stdout.write(process.cwd() + " " + process.env.REELSMITH_TEST)'),
      cwd: root,
      env: {
        REELSMITH_TEST: 'yes',
        ...(systemRoot === undefined ? {} : { SystemRoot: systemRoot }),
      },
    });
    expect(result.ok && text(result.value.stdout)).toBe(`${root} yes`);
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
    const echo = node('process.stdout.write(process.argv.slice(1).join(" ") + "\\n")');
    const result = await runner.run({ ...echo, args: [...echo.args, name, '$HOME', ';', '*'] });
    expect(result.ok && text(result.value.stdout)).toBe(`${name} $HOME ; *\n`);
  });

  it('opens a file whose path has spaces and non-ASCII', async () => {
    const result = await runner.run({ file: 'cat', args: [join(dir, `${name}.txt`)] });
    expect(result.ok && text(result.value.stdout)).toBe('inside');
  });
});
