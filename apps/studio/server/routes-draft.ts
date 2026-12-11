// POST /api/draft: one draft window of the live preview, asked of the render_draft tool.
import { pick, requireString, type Route, type RouteContext } from './http-kit.js';
import { RENDER_OPTION_KEYS } from './routes-render.js';
import type { BridgeDeps } from './routes-plan.js';
import { outcomeBody, type ToolOutcome } from './tool-port.js';
import { BridgeError } from './work-files.js';

/** The window and shape of a draft; the sound and look options ride along as in render. */
export const DRAFT_ARG_KEYS = ['startMs', 'endMs', 'canvas', 'scale', 'stride', 'audio'] as const;

const NO_TOOL = /render_draft.*not found|unknown tool/iu;

function unavailable(): BridgeError {
  return new BridgeError(501, 'DRAFT_UNAVAILABLE');
}

async function callDraft(deps: BridgeDeps, ctx: RouteContext): Promise<ToolOutcome> {
  const options = (ctx.body['options'] ?? {}) as Record<string, unknown>;
  const args = {
    planId: requireString(ctx.body, 'planId'),
    ...pick(ctx.body, DRAFT_ARG_KEYS),
    ...pick(options, RENDER_OPTION_KEYS),
  };
  try {
    return await deps.tools.call('render_draft', args, ctx.signal);
  } catch (error) {
    if (error instanceof Error && NO_TOOL.test(error.message)) throw unavailable();
    throw error;
  }
}

async function draft(deps: BridgeDeps, ctx: RouteContext) {
  const outcome = await callDraft(deps, ctx);
  if (outcome.isError && NO_TOOL.test(outcome.text)) throw unavailable();
  return outcomeBody(outcome);
}

export function draftRoutes(deps: BridgeDeps): Route[] {
  return [{ method: 'POST', path: '/api/draft', handler: (ctx) => draft(deps, ctx) }];
}
