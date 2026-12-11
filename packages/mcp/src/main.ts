#!/usr/bin/env node
// stdio entry point. stdout carries the MCP protocol: nothing else may ever write to it.
// Diagnostics go to stderr and <REELSMITH_HOME>/.work/logs/mcp.log as JSON lines.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createContainer } from './container.js';
import { createServer, createUnavailableServer } from './server.js';

const fake = process.env['REELSMITH_FAKE'] === '1' || process.env['REELSMITH_FAKE'] === 'true';
// A missing ffmpeg does not stop the server: every tool answers with the error and its hint
// (createContainer has already logged it).
const container = await createContainer({ mode: fake ? 'fake' : 'real' });

if (container.ok) {
  const running = container.value;
  await running.start();
  const server = createServer(running);
  // The host closing stdin, or a signal, ends running drafts first so no ffmpeg is orphaned.
  const shutdown = (): void => {
    void running.stop().finally(() => process.exit(0));
  };
  server.server.onclose = shutdown;
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  await server.connect(new StdioServerTransport());
} else {
  await createUnavailableServer(container.error).connect(new StdioServerTransport());
}
