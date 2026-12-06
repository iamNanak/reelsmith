import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { EngineError } from '@reelsmith/schema';
import { registerAnalyzeTool } from './adapters/tools/analyze.tool.js';
import { registerJobStatusTool } from './adapters/tools/job-status.tool.js';
import { registerLookTool } from './adapters/tools/look.tool.js';
import { registerPlanEditTool } from './adapters/tools/plan-edit.tool.js';
import { registerRenderTool } from './adapters/tools/render.tool.js';
import { errorResult } from './adapters/tools/tool-kit.js';
import { SERVER_NAME, SERVER_VERSION, type Container } from './container.js';

const INSTRUCTIONS = `Reelsmith turns a raw phone clip into a finished vertical reel.
Flow: analyze (clipPath) → write an edit plan using the analysisId and word indexes → plan_edit (fix any issues it lists) → render (planId) → job_status until done → look to check frames.`;

export const TOOL_NAMES = ['analyze', 'plan_edit', 'render', 'job_status', 'look'] as const;

/** Builds the MCP server with the Phase 1 tools: analyze, plan_edit, render, job_status, look. */
export function createServer(container: Container): McpServer {
  const server = new McpServer(
    { name: container.serverName, version: container.serverVersion },
    { instructions: INSTRUCTIONS },
  );
  const { services } = container;
  registerAnalyzeTool(server, services);
  registerPlanEditTool(server, services);
  registerRenderTool(server, services);
  registerJobStatusTool(server, services);
  registerLookTool(server, services);
  return server;
}

/**
 * A server whose tools all answer with the start-up error, so the host shows the agent
 * why Reelsmith cannot work (and how to fix it) instead of a silent failed connection.
 */
export function createUnavailableServer(error: EngineError): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  for (const name of TOOL_NAMES) {
    server.registerTool(name, { description: `Unavailable: ${error.message}` }, () =>
      errorResult(error),
    );
  }
  return server;
}
