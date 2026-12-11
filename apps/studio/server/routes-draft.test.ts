import { mkdtemp } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBridge } from './bridge.js';
import type { ToolCaller, ToolOutcome } from './tool-port.js';
import { createWorkFiles } from './work-files.js';

interface Recorded {
  args: Record<string, unknown>;
  signal: AbortSignal | undefined;
  name: string;
}

function fakeTool(reply: Partial<ToolOutcome> | Error) {
  const calls: Recorded[] = [];
  const tools: ToolCaller = {
    call: (name, args, signal) => {
      calls.push({ name, args, signal });
      if (reply instanceof Error) return Promise.reject(reply);
      return Promise.resolve({ text: '', structured: {}, isError: false, images: [], ...reply });
    },
  };
  return { tools, calls };
}

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

async function start(tools: ToolCaller): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'studio-draft-'));
  const bridge = createBridge({ tools, files: createWorkFiles(home), pollMs: 1 });
  server = createServer((req, res) => {
    void bridge(req, res).then((handled) => {
      if (!handled) res.writeHead(418).end();
    });
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${String(port)}`;
}

const post = (base: string, body: unknown) =>
  fetch(`${base}/api/draft`, { method: 'POST', body: JSON.stringify(body) });

describe('POST /api/draft', () => {
  it('maps the ask and render options onto render_draft', async () => {
    const { tools, calls } = fakeTool({ structured: { videoPath: '/w/d.mp4' } });
    const base = await start(tools);
    const ask = {
      planId: 'pl-1',
      startMs: 0,
      endMs: 6000,
      scale: 0.5,
      junk: 1,
      options: { emojis: 'auto', junk: 2 },
    };
    const res = await post(base, ask);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe('render_draft');
    expect(calls[0]?.args).toEqual({
      planId: 'pl-1',
      startMs: 0,
      endMs: 6000,
      scale: 0.5,
      emojis: 'auto',
    });
  });

  it('passes an abort signal through', async () => {
    const { tools, calls } = fakeTool({});
    const base = await start(tools);
    await post(base, { planId: 'pl-1', startMs: 0, endMs: 6000 });
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('answers 501 DRAFT_UNAVAILABLE when the server has no render_draft', async () => {
    const { tools } = fakeTool({
      isError: true,
      text: 'MCP error -32602: Tool render_draft not found',
    });
    const base = await start(tools);
    const res = await post(base, { planId: 'pl-1', startMs: 0, endMs: 6000 });
    expect(res.status).toBe(501);
    expect(await res.json()).toEqual({ ok: false, error: 'DRAFT_UNAVAILABLE' });
  });

  it('answers 501 when the call throws the same text', async () => {
    const { tools } = fakeTool(new Error('Tool render_draft not found'));
    const base = await start(tools);
    const res = await post(base, { planId: 'pl-1', startMs: 0, endMs: 6000 });
    expect(res.status).toBe(501);
  });

  it('a tool error is passed on as the answer', async () => {
    const { tools } = fakeTool({
      isError: true,
      text: 'out of range',
      structured: { error: { code: 'DRAFT_OUT_OF_RANGE' } },
    });
    const base = await start(tools);
    const res = await post(base, { planId: 'pl-1', startMs: 0, endMs: 6000 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'DRAFT_OUT_OF_RANGE' } });
  });
});
