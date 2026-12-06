#!/usr/bin/env node
// stdio entry point. stdout carries the MCP protocol: nothing else may ever write to it.
// Diagnostics go to stderr and <REELSMITH_HOME>/.work/logs/mcp.log as JSON lines.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createJsonLogger } from './adapters/json-logger.adapter.js';
import { createContainer } from './container.js';
import { createServer, createUnavailableServer } from './server.js';

const fake = process.env['REELSMITH_FAKE'] === '1' || process.env['REELSMITH_FAKE'] === 'true';
const container = createContainer({ mode: fake ? 'fake' : 'real' });

if (container.ok) {
  await container.value.start();
  await createServer(container.value).connect(new StdioServerTransport());
} else {
  createJsonLogger({ stream: process.stderr }).error('reelsmith mcp cannot start its engine', {
    ...container.error,
  });
  await createUnavailableServer(container.error).connect(new StdioServerTransport());
}
