// Starts the built Reelsmith MCP server over stdio, the way a host app does (see tests/smoke).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { ToolCaller, ToolOutcome } from './tool-port.js';

/** The server waits ≤ REELSMITH_WAIT_MS per call, so this only guards a hung server. */
const CALL_TIMEOUT_MS = 58_000;

export interface McpToolClient extends ToolCaller {
  /** A tool's description as the server lists it ('' when there is no such tool). */
  toolDescription(name: string): Promise<string>;
  stderrTail(lines?: number): string;
  close(): Promise<void>;
}

export interface ContentPart {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

export async function startMcpClient(req: {
  mainJs: string;
  env: Record<string, string>;
}): Promise<McpToolClient> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [req.mainJs],
    env: req.env,
    stderr: 'pipe',
  });
  const stderr: string[] = [];
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderr.push(chunk.toString('utf8'));
    if (stderr.length > 400) stderr.splice(0, 200);
  });
  const client = new Client({ name: 'reelsmith-studio', version: '0.0.0' });
  await client.connect(transport);
  return {
    call: (name, args, signal) => callTool(client, { name, args, signal }),
    toolDescription: async (name) =>
      (await client.listTools()).tools.find((t) => t.name === name)?.description ?? '',
    stderrTail: (lines = 20) => stderr.join('').split('\n').slice(-lines).join('\n'),
    close: () => client.close(),
  };
}

async function callTool(
  client: Client,
  req: { name: string; args: Record<string, unknown>; signal?: AbortSignal | undefined },
): Promise<ToolOutcome> {
  const result = await client.callTool({ name: req.name, arguments: req.args }, undefined, {
    timeout: CALL_TIMEOUT_MS,
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  });
  const content = (result.content ?? []) as ContentPart[];
  return {
    text: content.find((c) => c.type === 'text')?.text ?? '',
    structured: (result.structuredContent ?? {}) as Record<string, unknown>,
    isError: result.isError === true,
    images: labelledImages(content),
  };
}

/** Images with the text part that came just before each one, as its label. */
export function labelledImages(content: readonly ContentPart[]): ToolOutcome['images'] {
  return content.flatMap((c, i) => {
    if (c.type !== 'image') return [];
    const before = content[i - 1];
    const label = before?.type === 'text' ? before.text : undefined;
    return [
      { data: c.data ?? '', mimeType: c.mimeType ?? '', ...(label === undefined ? {} : { label }) },
    ];
  });
}
