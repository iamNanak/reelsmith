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
  // The host closing stdin ends running drafts only: a running render job still finishes and
  // the process exits on its own. A signal ends the drafts (waiting at most 5 s), then exits.
  server.server.onclose = () => {
    void running.stop();
  };
  const onSignal = (code: number) => (): void => {
    const bound = new Promise((resolve) => setTimeout(resolve, 5_000).unref());
    void Promise.race([running.stop(), bound]).finally(() => process.exit(code));
  };
  process.once('SIGINT', onSignal(130));
  process.once('SIGTERM', onSignal(143));
  await server.connect(new StdioServerTransport());
} else {
  await createUnavailableServer(container.error).connect(new StdioServerTransport());
}
