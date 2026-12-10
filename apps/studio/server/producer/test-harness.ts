// Test helpers for the producer routes: a fake MCP client, a fake process runner and a bridge on
// a temp Reelsmith home holding the billboard example clip (an-1, plans pl-abc and pl-def).
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createBridge } from '../bridge.js';
import type { ToolCaller, ToolOutcome } from '../tool-port.js';
import { createWorkFiles } from '../work-files.js';
import { createRuleAgent } from './command-parser.js';
import type { EditAgent } from './edit-agent.port.js';
import type { ProcessPort, RunResult } from './process-run.js';
import { createStudioStore } from './studio-store.js';

type Reply = Partial<ToolOutcome> | ((args: Record<string, unknown>) => Partial<ToolOutcome>);

export function fakeTools(replies: Record<string, Reply[]>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const tools: ToolCaller = {
    call: (name, args) => {
      calls.push({ name, args });
      const queue = replies[name] ?? [];
      const next = queue.length > 1 ? queue.shift() : queue[0];
      const reply = typeof next === 'function' ? next(args) : (next ?? {});
      return Promise.resolve({ text: '', structured: {}, isError: false, images: [], ...reply });
    },
  };
  return { tools, calls };
}

export function fakeProc(opts: {
  have?: string[];
  run?: (cmd: string, args: readonly string[]) => RunResult;
}) {
  const runs: { cmd: string; args: readonly string[] }[] = [];
  const proc: ProcessPort = {
    which: (name) =>
      Promise.resolve(opts.have?.includes(name) === true ? `/bin/${name}` : undefined),
    run: (cmd, args) => {
      runs.push({ cmd, args });
      return Promise.resolve(opts.run?.(cmd, args) ?? { code: 0, stdout: '', stderr: '' });
    },
  };
  return { proc, runs };
}

const EXAMPLES = resolve(import.meta.dirname, '../../../../docs/examples');

export async function makeHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'studio-producer-'));
  const work = join(home, '.work', 'an-1');
  await mkdir(work, { recursive: true });
  const analysis = JSON.parse(
    await readFile(join(EXAMPLES, 'billboard-analysis.json'), 'utf8'),
  ) as object;
  const plan = JSON.parse(await readFile(join(EXAMPLES, 'billboard-plan.json'), 'utf8')) as object;
  await writeFile(
    join(work, 'analysis.json'),
    JSON.stringify({ analysis: { ...analysis, id: 'an-1' } }),
  );
  await writeFile(join(work, 'plan-abc.json'), JSON.stringify(plan));
  const older = {
    ...plan,
    cuts: [],
    captions: { enabled: true, emphasis: [10], overrides: [], replace: [] },
  };
  await writeFile(join(work, 'plan-def.json'), JSON.stringify(older));
  return home;
}

export async function startProducer(req: {
  home: string;
  tools: ToolCaller;
  proc?: ProcessPort;
  agent?: EditAgent;
}): Promise<{ base: string; server: Server }> {
  const producer = {
    agent: req.agent ?? createRuleAgent(),
    store: createStudioStore(req.home),
    proc: req.proc ?? fakeProc({}).proc,
    platform: 'darwin' as const,
    stylesDir: resolve(import.meta.dirname, '../../../../styles'),
  };
  const bridge = createBridge({
    tools: req.tools,
    files: createWorkFiles(req.home),
    pollMs: 1,
    producer,
  });
  const server = createServer((rq, rs) => void bridge(rq, rs));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${String(port)}`, server };
}

export async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  return { status: res.status, ...((await res.json()) as Record<string, unknown>) };
}
