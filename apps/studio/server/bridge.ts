// The studio's HTTP API: one node:http request handler over the MCP tools. Mounted in the Vite
// dev server (bound to 127.0.0.1) or a plain http.createServer.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { errorStatus, matchPath, readBody, sendJson, type Route } from './http-kit.js';
import { planRoutes, type BridgeDeps } from './routes-plan.js';
import { renderRoutes } from './routes-render.js';

export type { BridgeDeps } from './routes-plan.js';

/** Resolves true when the request was an /api request (answered), false to pass it on. */
export type BridgeHandler = (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;

export function createBridge(deps: BridgeDeps): BridgeHandler {
  const routes = [...planRoutes(deps), ...renderRoutes(deps)];
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith('/api/')) return false;
    const found = findRoute(routes, req.method ?? 'GET', url.pathname);
    if (found === undefined) {
      sendJson(res, 404, { ok: false, error: `No route ${req.method ?? ''} ${url.pathname}` });
      return true;
    }
    try {
      const body = await readBody(req);
      const ctx = { req, res, params: found.params, query: url.searchParams, body };
      const answer = await found.route.handler(ctx);
      if (answer !== undefined && !res.headersSent) sendJson(res, 200, answer);
    } catch (error) {
      const { status, message } = errorStatus(error);
      if (res.headersSent) res.end();
      else sendJson(res, status, { ok: false, error: message });
    }
    return true;
  };
}

function findRoute(routes: readonly Route[], method: string, path: string) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const params = matchPath(route.path, path);
    if (params !== undefined) return { route, params };
  }
  return undefined;
}
