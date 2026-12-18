// Routes for the skill store tab: list the bundled skills, add one to an agent, remove it.
import { requireString, type Route, type RouteContext } from './http-kit.js';
import { AGENTS, isAgent, type AgentId, type SkillStore } from './skill-store.js';
import { BridgeError } from './work-files.js';

function agentOf(body: Record<string, unknown>): AgentId {
  const agent = body['agent'];
  if (!isAgent(agent))
    throw new BridgeError(400, `"agent" must be one of ${Object.keys(AGENTS).join(', ')}`);
  return agent;
}

export function skillRoutes(store: SkillStore | undefined): Route[] {
  if (store === undefined) return [];
  const change =
    (op: 'add' | 'remove') =>
    async ({ body }: RouteContext) => {
      const id = requireString(body, 'id');
      return { ok: true, id, status: await store[op](id, agentOf(body)) };
    };
  return [
    {
      method: 'GET',
      path: '/api/skills',
      handler: async () => ({ ok: true, skills: await store.list() }),
    },
    { method: 'POST', path: '/api/skills/add', handler: change('add') },
    { method: 'POST', path: '/api/skills/remove', handler: change('remove') },
  ];
}
