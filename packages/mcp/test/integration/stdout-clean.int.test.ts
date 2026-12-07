/**
 * On a stdio MCP server, stdout IS the protocol: one stray console.log breaks the host's
 * connection. This spawns the built server exactly as a host does (`node dist/main.js`),
 * drives it with raw JSON-RPC, and checks that every stdout line is a JSON-RPC message.
 *
 * Why the built file and not the sources: hosts run dist/main.js, and Node cannot run our
 * TypeScript sources directly (they import `.js` paths that exist only after a build).
 * tsc builds mcp and the packages it loads in real mode once in beforeAll (a few seconds).
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeSpeechClip, realEngineMissing, realEnv } from '../real-engine.js';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const mainJs = join(repo, 'packages/mcp/dist/main.js');
let home = '';

beforeAll(async () => {
  // node + tsc's JS entry, not node_modules/.bin/tsc: that is a shell shim (tsc.cmd on Windows).
  const tsc = createRequire(join(repo, 'package.json')).resolve('typescript/bin/tsc');
  for (const pkg of [
    'schema',
    'platform',
    'analyze',
    'encode',
    'render',
    'viz',
    'edit',
    'clone',
    'mcp',
  ]) {
    const project = join(repo, 'packages', pkg, 'tsconfig.build.json');
    execFileSync(process.execPath, [tsc, '-p', project], {
      stdio: 'pipe',
    });
  }
  home = await mkdtemp(join(tmpdir(), 'reelsmith-stdout-'));
  await writeFile(join(home, 'take1.mov'), 'fake clip bytes');
}, 120_000);

afterAll(async () => {
  if (home === '') return;
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

interface Session {
  readonly stdoutLines: string[];
  readonly stderrLines: string[];
  readonly responses: Map<number, Record<string, unknown>>;
}

/** Sends the messages one by one, waiting for each request's response, then stops the server. */
async function drive(
  env: Record<string, string>,
  messages: Record<string, unknown>[],
): Promise<Session> {
  const child = spawn(process.execPath, [mainJs], {
    env: { ...process.env, ...env },
    stdio: 'pipe',
  });
  const session: Session = { stdoutLines: [], stderrLines: [], responses: new Map() };
  let stdoutBuffer = '';
  const waiters = new Map<number, () => void>();
  child.stdout.on('data', (chunk: Buffer) => {
    stdoutBuffer += chunk.toString('utf8');
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop() ?? '';
    for (const line of lines) {
      session.stdoutLines.push(line);
      const parsed = tryParse(line);
      if (typeof parsed?.['id'] === 'number') {
        session.responses.set(parsed['id'], parsed);
        waiters.get(parsed['id'])?.();
      }
    }
  });
  child.stderr.on('data', (chunk: Buffer) =>
    session.stderrLines.push(...chunk.toString('utf8').split('\n').filter(Boolean)),
  );
  for (const message of messages) {
    const id = message['id'];
    const answered =
      typeof id === 'number' ? new Promise<void>((resolve) => waiters.set(id, resolve)) : undefined;
    child.stdin.write(`${JSON.stringify(message)}\n`);
    await answered;
  }
  child.kill('SIGTERM');
  await new Promise((resolve) => child.on('close', resolve));
  if (stdoutBuffer !== '') {
    session.stdoutLines.push(stdoutBuffer);
  }
  return session;
}

function tryParse(line: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(line) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

const handshake = [
  {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'stdout-test', version: '0' },
    },
  },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
];

function call(id: number, name: string, args: Record<string, unknown>): Record<string, unknown> {
  return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } };
}

function expectCleanStdout(session: Session): void {
  expect(session.stdoutLines.length).toBeGreaterThan(0);
  for (const line of session.stdoutLines) {
    const message = tryParse(line);
    expect(message, `stdout line is not JSON: ${line}`).toBeDefined();
    expect(message?.['jsonrpc']).toBe('2.0');
  }
}

describe('stdout carries only JSON-RPC', () => {
  it('in fake mode, through analyze, a failing call and logging', async () => {
    const session = await drive(
      { REELSMITH_FAKE: '1', REELSMITH_HOME: home, REELSMITH_WAIT_MS: '10000' },
      [
        ...handshake,
        call(3, 'analyze', { clipPath: join(home, 'take1.mov') }),
        call(4, 'analyze', { clipPath: 'relative/take.mov' }),
        call(5, 'job_status', { jobId: 'rj-missing' }),
      ],
    );
    expectCleanStdout(session);
    const tools = (session.responses.get(2)?.['result'] as { tools: { name: string }[] }).tools;
    expect(tools.map((tool) => tool.name)).toContain('plan_edit');
    expect(JSON.stringify(session.responses.get(3))).toContain('analysisId');
    expect(JSON.stringify(session.responses.get(4))).toContain('PATH_RELATIVE');
    // Diagnostics went to stderr as JSON lines instead.
    expect(session.stderrLines.length).toBeGreaterThan(0);
    for (const line of session.stderrLines) {
      expect(tryParse(line)?.['level']).toBeDefined();
    }
  }, 60_000);

  it.skipIf(realEngineMissing() !== undefined)(
    'in real mode, through a real analyze, a failing call and logging',
    async () => {
      const clipPath = await makeSpeechClip(home, { name: 'real-take.mp4' });
      const env = realEnv({ REELSMITH_FAKE: '', REELSMITH_HOME: home, REELSMITH_WAIT_MS: '50000' });
      const session = await drive(env, [
        ...handshake,
        call(3, 'analyze', { clipPath, language: 'en' }),
        call(4, 'render', { planId: 'pl-missing' }),
      ]);
      expectCleanStdout(session);
      expect(JSON.stringify(session.responses.get(3))).toContain('analysisId');
      expect(JSON.stringify(session.responses.get(4))).toContain('PLAN_NOT_FOUND');
      expect(session.stderrLines.some((line) => line.includes('real engine ready'))).toBe(true);
    },
    90_000,
  );
});
