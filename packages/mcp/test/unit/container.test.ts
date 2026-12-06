import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createJsonLogger } from '../../src/adapters/json-logger.adapter.js';
import { createContainer } from '../../src/container.js';
import { createUnavailableServer, TOOL_NAMES } from '../../src/server.js';

const temps: string[] = [];

afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-container-'));
  temps.push(dir);
  return dir;
}

describe('createContainer', () => {
  it("returns a clear EngineError in 'real' mode until the engine is wired", () => {
    const result = createContainer({ mode: 'real', env: {} });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ENGINE_NOT_WIRED');
      expect(result.error.hint).toContain('REELSMITH_FAKE=1');
    }
  });

  it("builds a working container in 'fake' mode and logs config warnings to the log stream", async () => {
    const home = await temp();
    const lines: string[] = [];
    const result = createContainer({
      mode: 'fake',
      env: { REELSMITH_HOME: home, REELSMITH_WAIT_MS: 'soon' },
      homeDir: home,
      logStream: { write: (line: string) => lines.push(line) },
    });
    expect(result.ok).toBe(true);
    expect(lines.map((line) => JSON.parse(line) as { level: string })[0]?.level).toBe('warn');
    if (result.ok) {
      expect(result.value.services.config).toMatchObject({ home, waitMs: 40_000 });
    }
  });
});

describe('createUnavailableServer', () => {
  it('answers every tool with the start-up error', async () => {
    const server = createUnavailableServer({
      code: 'ENGINE_NOT_WIRED',
      message: 'not wired',
      hint: 'fix',
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '0' });
    await Promise.all([server.connect(b), client.connect(a)]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
    const result = await client.callTool({ name: 'render', arguments: { planId: 'x' } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('ENGINE_NOT_WIRED: not wired');
    await client.close();
  });
});

describe('createJsonLogger', () => {
  it('writes one JSON object per line to the stream and the log file', async () => {
    const dir = await temp();
    const lines: string[] = [];
    const filePath = join(dir, 'logs', 'mcp.log');
    const logger = createJsonLogger({
      stream: { write: (line: string) => lines.push(line) },
      filePath,
      now: () => new Date('2026-12-07T00:00:00.000Z'),
    });
    logger.info('hello', { jobId: 'rj-1' });
    logger.error('boom');
    expect(lines).toEqual([
      '{"t":"2026-12-07T00:00:00.000Z","level":"info","msg":"hello","jobId":"rj-1"}\n',
      '{"t":"2026-12-07T00:00:00.000Z","level":"error","msg":"boom"}\n',
    ]);
    expect(await readFile(filePath, 'utf8')).toBe(lines.join(''));
  });

  it('keeps logging to the stream when the log file cannot be written', () => {
    const lines: string[] = [];
    const logger = createJsonLogger({
      stream: { write: (line: string) => lines.push(line) },
      filePath: '/dev/null/cannot/exist.log',
    });
    logger.warn('still here');
    expect(lines).toHaveLength(1);
  });
});
