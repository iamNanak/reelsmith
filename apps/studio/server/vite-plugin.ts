// Runs the bridge inside the Vite dev server, so one `pnpm dev` serves the UI and the API.
import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { createBridge, type BridgeHandler } from './bridge.js';
import { startMcpClient, type McpToolClient } from './mcp-client.js';
import { sendJson } from './http-kit.js';
import { createWorkFiles, defaultHome } from './work-files.js';

/** Short tool waits so render and analyze hand back a jobId at once and progress can stream. */
const TOOL_WAIT_MS = '1500';
const POLL_MS = 250;

export function studioBridge(): Plugin {
  return {
    name: 'reelsmith-studio-bridge',
    configureServer(server) {
      const ready = startBridge(server.config.root);
      server.httpServer?.on('close', () => {
        void ready.then(({ client }) => client.close()).catch(() => undefined);
      });
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (!(req.url ?? '').startsWith('/api/')) {
          next();
          return;
        }
        void handle({ ready, req, res, server });
      });
    },
  };
}

async function startBridge(
  root: string,
): Promise<{ client: McpToolClient; bridge: BridgeHandler }> {
  const mainJs = resolve(root, '../../packages/mcp/dist/main.js');
  if (!existsSync(mainJs)) {
    throw new Error(
      `${mainJs} is missing: run "pnpm --filter @reelsmith/studio dev" (it builds it)`,
    );
  }
  const home = defaultHome(process.env, process.platform);
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    REELSMITH_HOME: home,
    REELSMITH_WAIT_MS: TOOL_WAIT_MS,
  };
  const client = await startMcpClient({ mainJs, env });
  const bridge = createBridge({ tools: client, files: createWorkFiles(home), pollMs: POLL_MS });
  return { client, bridge };
}

async function handle(req: {
  ready: Promise<{ bridge: BridgeHandler }>;
  req: IncomingMessage;
  res: ServerResponse;
  server: ViteDevServer;
}): Promise<void> {
  try {
    const { bridge } = await req.ready;
    await bridge(req.req, req.res);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    req.server.config.logger.error(`[studio bridge] ${message}`);
    if (!req.res.headersSent) sendJson(req.res, 503, { ok: false, error: message });
  }
}
