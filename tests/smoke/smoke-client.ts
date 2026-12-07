// A stdio MCP client that starts the built server the way a host app does.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export interface ToolOutcome {
  readonly text: string;
  readonly structured: Record<string, unknown>;
  readonly isError: boolean;
  readonly images: readonly { data: string; mimeType: string }[];
}

export interface SmokeClient {
  call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
  /** Polls job_status like an agent until the job ends; returns the last answer. */
  untilDone(jobId: string): Promise<ToolOutcome>;
  /** The server's stderr (JSON log lines), for diagnosing a failure. */
  stderrTail(lines?: number): string;
  close(): Promise<void>;
}

/** Each call stays under the SDK's 60 s default; the server waits ≤ 40 s per call. */
const CALL_TIMEOUT_MS = 58_000;
const MAX_POLLS = 200;

export async function startSmokeClient(req: {
  mainJs: string;
  env: Record<string, string>;
}): Promise<SmokeClient> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [req.mainJs],
    env: req.env,
    stderr: 'pipe',
  });
  const stderr: string[] = [];
  transport.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk.toString('utf8')));
  const client = new Client({ name: 'reelsmith-smoke', version: '0.0.0' });
  await client.connect(transport);
  const call = (name: string, args: Record<string, unknown>) => callTool(client, name, args);
  return {
    call,
    untilDone: (jobId) => untilDone(call, jobId),
    stderrTail: (lines = 20) => stderr.join('').split('\n').slice(-lines).join('\n'),
    close: () => client.close(),
  };
}

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolOutcome> {
  const result = await client.callTool({ name, arguments: args }, undefined, {
    timeout: CALL_TIMEOUT_MS,
  });
  const content = (result.content ?? []) as {
    type: string;
    text?: string;
    data?: string;
    mimeType?: string;
  }[];
  return {
    text: content.find((c) => c.type === 'text')?.text ?? '',
    structured: (result.structuredContent ?? {}) as Record<string, unknown>,
    isError: result.isError === true,
    images: content
      .filter((c) => c.type === 'image')
      .map((c) => ({ data: c.data ?? '', mimeType: c.mimeType ?? '' })),
  };
}

async function untilDone(call: SmokeClient['call'], jobId: string): Promise<ToolOutcome> {
  for (let i = 0; i < MAX_POLLS; i++) {
    const status = await call('job_status', { jobId });
    if (!['queued', 'running'].includes(String(status.structured['state']))) return status;
  }
  throw new Error(`job ${jobId} did not finish after ${String(MAX_POLLS)} polls`);
}
