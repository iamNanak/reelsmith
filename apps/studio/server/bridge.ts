// The studio's HTTP API: one node:http request handler over the MCP tools. Mounted in the Vite
// dev server (bound to 127.0.0.1) or a plain http.createServer.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { clientGone, errorStatus, matchPath, readBody, sendJson, type Route } from './http-kit.js';
import { planRoutes, type BridgeDeps } from './routes-plan.js';
import { producerRoutes, type ProducerDeps } from './producer/routes-producer.js';
import { brollRoutes } from './routes-broll.js';
import { featureRoutes, type FeatureDirs } from './routes-features.js';
import { draftRoutes } from './routes-draft.js';
import { renderRoutes } from './routes-render.js';
import { researchRoutes } from './routes-research.js';
import { skillRoutes } from './routes-skills.js';
import type { SkillStore } from './skill-store.js';

export type { BridgeDeps } from './routes-plan.js';

/** Everything the bridge can be given; only tools, files and pollMs are required. */
export type AllDeps = BridgeDeps &
  FeatureDirs & { producer?: ProducerDeps; brollDir?: string; skills?: SkillStore };

/** Resolves true when the request was an /api request (answered), false to pass it on. */
export type BridgeHandler = (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;

export function createBridge(deps: AllDeps): BridgeHandler {
  const routes = allRoutes(deps);
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith('/api/')) return false;
    const found = findRoute(routes, req.method ?? 'GET', url.pathname);
    if (found === undefined) {
      sendJson(res, 404, { ok: false, error: `No route ${req.method ?? ''} ${url.pathname}` });
      return true;
    }
    await answer({ req, res, found, query: url.searchParams });
    return true;
  };
}

async function answer(req: {
  req: IncomingMessage;
  res: ServerResponse;
  found: { route: Route; params: Record<string, string> };
  query: URLSearchParams;
}): Promise<void> {
  const { res, found } = req;
  try {
    const body = found.route.raw === true ? {} : await readBody(req.req);
    const signal = clientGone(res);
    const ctx = { req: req.req, res, params: found.params, query: req.query, body, signal };
    const reply = await found.route.handler(ctx);
    if (reply !== undefined && !res.headersSent) sendJson(res, 200, reply);
  } catch (error) {
    const { status, message } = errorStatus(error);
    if (res.headersSent) res.end();
    else sendJson(res, status, { ok: false, error: message });
  }
}

function allRoutes(deps: AllDeps): Route[] {
  const extra = deps.producer === undefined ? [] : producerRoutes(deps, deps.producer);
  return [
    ...planRoutes(deps),
    ...renderRoutes(deps),
    ...draftRoutes(deps),
    ...brollRoutes(deps),
    ...researchRoutes(deps),
    ...featureRoutes(deps),
    ...skillRoutes(deps.skills),
    ...extra,
  ];
}

function findRoute(routes: readonly Route[], method: string, path: string) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const params = matchPath(route.path, path);
    if (params !== undefined) return { route, params };
  }
  return undefined;
}
