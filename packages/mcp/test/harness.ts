import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { createFakeReelRenderer } from '../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createSystemClock } from '../src/adapters/system.adapter.js';
import { createContainer, type Adapters, type Container } from '../src/container.js';
import { createServer } from '../src/server.js';
import { examplePlanJson } from './fixtures.js';

export interface CallOutcome {
  readonly text: string;
  readonly structured: Record<string, unknown>;
  readonly isError: boolean;
  readonly images: readonly { data: string; mimeType: string }[];
  readonly texts: readonly string[];
}

export interface Harness {
  readonly client: Client;
  readonly container: Container;
  readonly home: string;
  readonly logs: string[];
  call(name: string, args: Record<string, unknown>, options?: RequestOptions): Promise<CallOutcome>;
  /** Writes a fake clip file and returns its real path. */
  clip(name: string, content?: string): Promise<string>;
  /** The example plan, pointed at this clip and analysis. */
  plan(
    clipPath: string,
    analysisId: string,
    over?: Record<string, unknown>,
  ): Record<string, unknown>;
  close(): Promise<void>;
}

export interface HarnessOptions {
  readonly waitMs?: number;
  readonly fakeStepMs?: number;
  readonly overrides?: Partial<Adapters>;
  /** Share a home folder with another harness (two host apps on one machine). */
  readonly home?: string;
  /** Runs after the home folder exists and before the server starts (restart tests). */
  readonly beforeStart?: (home: string) => Promise<void>;
  /** Real mode (createContainer({ mode: 'real' })) with these extra variables (styles, models). */
  readonly realEnv?: Record<string, string>;
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const home = options.home ?? (await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-mcp-'))));
  await options.beforeStart?.(home);
  const logs: string[] = [];
  const container = await buildContainer(options, { home, logs });
  await container.start();
  const server = createServer(container);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'reelsmith-test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return {
    client,
    container,
    home,
    logs,
    call: (name, args, requestOptions) => call(client, { name, args, requestOptions }),
    clip: async (name, content = 'fake clip bytes') => {
      const path = join(home, 'clips', name);
      await mkdir(join(home, 'clips'), { recursive: true });
      await writeFile(path, content);
      return realpath(path);
    },
    plan: (clipPath, analysisId, over = {}) => ({
      ...examplePlanJson(),
      source: { kind: 'clip', path: clipPath, analysisId },
      ...over,
    }),
    close: async () => {
      await client.close();
      if (options.home === undefined) {
        await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    },
  };
}

async function buildContainer(
  options: HarnessOptions,
  at: { home: string; logs: string[] },
): Promise<Container> {
  const env = { REELSMITH_HOME: at.home, REELSMITH_WAIT_MS: String(options.waitMs ?? 5_000) };
  const real = options.realEnv !== undefined;
  const created = await createContainer({
    mode: real ? 'real' : 'fake',
    env: { ...options.realEnv, ...env },
    homeDir: at.home,
    logStream: { write: (line: string) => at.logs.push(line) },
    fakeStepMs: options.fakeStepMs ?? 0,
    pollMs: 10,
    // Fake mode gets placeholder output: tool tests never depend on ffmpeg being installed.
    overrides: real
      ? { ...options.overrides }
      : { renderer: createFakeReelRenderer({ clock: createSystemClock() }), ...options.overrides },
  });
  if (!created.ok) {
    throw new Error(created.error.message);
  }
  return created.value;
}

async function call(
  client: Client,
  req: { name: string; args: Record<string, unknown>; requestOptions?: RequestOptions | undefined },
): Promise<CallOutcome> {
  const result = await client.callTool(
    { name: req.name, arguments: req.args },
    undefined,
    req.requestOptions,
  );
  const content = (result.content ?? []) as {
    type: string;
    text?: string;
    data?: string;
    mimeType?: string;
  }[];
  const texts = content.filter((c) => c.type === 'text').map((c) => c.text ?? '');
  const images = content
    .filter((c) => c.type === 'image')
    .map((c) => ({ data: c.data ?? '', mimeType: c.mimeType ?? '' }));
  return {
    text: texts[0] ?? '',
    texts,
    images,
    structured: (result.structuredContent ?? {}) as Record<string, unknown>,
    isError: result.isError === true,
  };
}

/** Analyses a fresh clip and saves the example plan for it; returns the ids. */
export async function analyzedAndPlanned(
  h: Harness,
  over: Record<string, unknown> = {},
): Promise<{ clipPath: string; analysisId: string; planId: string }> {
  const clipPath = await h.clip(`take-${String(Math.random()).slice(2, 8)}.mov`);
  let analyzed = await h.call('analyze', { clipPath });
  if (analyzed.structured['analysisId'] === undefined) {
    // Past the wait budget: poll the job, then ask again (instant now), as an agent would.
    await untilDone(h, analyzed.structured['jobId']);
    analyzed = await h.call('analyze', { clipPath });
  }
  const analysisId = String(analyzed.structured['analysisId']);
  const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId, over) });
  if (planned.isError) {
    throw new Error(planned.text);
  }
  return { clipPath, analysisId, planId: String(planned.structured['planId']) };
}

/** Polls job_status like an agent would, until the job ends. */
export async function untilDone(h: Harness, jobId: unknown): Promise<CallOutcome> {
  for (let i = 0; i < 500; i++) {
    const status = await h.call('job_status', { jobId, waitMs: 5_000 });
    if (!['queued', 'running'].includes(String(status.structured['state']))) {
      return status;
    }
  }
  throw new Error(`job ${String(jobId)} did not finish`);
}
