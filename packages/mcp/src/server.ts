import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Container } from './container.js';

/**
 * Builds the MCP server. Phase 1 tools (analyze, plan_edit, render, look)
 * register here, one file per tool under src/application/.
 */
export function createServer(container: Container): McpServer {
  return new McpServer({
    name: container.serverName,
    version: container.serverVersion,
  });
}
