// What the producer routes share: their dependencies, loading a clip's plan and analysis, and
// applying commands through revise (one undoable step, or a few when there are many).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEditPlan, type Analysis, type EditPlan } from '@reelsmith/schema';
import { requireString } from '../http-kit.js';
import { withPlan, type BridgeDeps } from '../routes-plan.js';
import { BridgeError } from '../work-files.js';
import type { Command, EditAgent } from './edit-agent.port.js';
import { MAX_COMMANDS } from './ops-check.js';
import type { ProcessPort } from './process-run.js';
import type { StudioStore } from './studio-store.js';

export interface ProducerDeps {
  readonly agent: EditAgent;
  readonly store: StudioStore;
  readonly proc: ProcessPort;
  readonly platform: NodeJS.Platform;
  /** The repo's `styles/` folder, for the caption size a style draws. */
  readonly stylesDir: string;
}

export interface Ids {
  readonly analysisId: string;
  readonly planId: string;
}

export function idsOf(body: Record<string, unknown>): Ids {
  return { analysisId: requireString(body, 'analysisId'), planId: requireString(body, 'planId') };
}

export async function loadClip(
  deps: BridgeDeps,
  ids: Ids,
): Promise<{ plan: EditPlan; analysis: Analysis }> {
  const [plan, analysis] = await Promise.all([
    deps.files.plan(ids),
    deps.files.analysis(ids.analysisId),
  ]);
  const parsed = parseEditPlan(plan);
  if (!parsed.ok) throw new BridgeError(500, `The saved plan ${ids.planId} does not parse`);
  return { plan: parsed.value, analysis: analysis as Analysis };
}

export interface AssetLists {
  readonly sounds: readonly { id: string; title: string }[];
  readonly musicTracks: readonly { id: string; installed: boolean; moods: readonly string[] }[];
}

export async function assetLists(deps: BridgeDeps): Promise<AssetLists> {
  const out = await deps.tools.call('list_assets', {});
  const s = out.structured as Partial<AssetLists>;
  return { sounds: s.sounds ?? [], musicTracks: s.musicTracks ?? [] };
}

interface CaptionsJson {
  sizePx?: number;
  presets?: Record<string, { sizePx?: number }>;
}

/** The caption size the plan's style and preset draw before any tweak; 88 when unknown. */
export async function captionSize(p: ProducerDeps, plan: EditPlan): Promise<number> {
  try {
    const file = join(p.stylesDir, plan.style.id.replace(/[^a-z0-9-]/gi, ''), 'captions.json');
    const json = JSON.parse(await readFile(file, 'utf8')) as CaptionsJson;
    const preset =
      plan.captions.preset === undefined ? undefined : json.presets?.[plan.captions.preset];
    return preset?.sizePx ?? json.sizePx ?? 88;
  } catch {
    return 88;
  }
}

/**
 * Applies commands with revise as one step named `description`; past revise's limit they go in
 * as consecutive steps ("… (1/2)"). Answers like /api/revise; stops at the first rejected step.
 */
export async function applyCommands(
  deps: BridgeDeps,
  req: Ids & { commands: readonly Command[]; description: string },
): Promise<Record<string, unknown>> {
  const chunks: Command[][] = [];
  for (let i = 0; i < req.commands.length; i += MAX_COMMANDS) {
    chunks.push(req.commands.slice(i, i + MAX_COMMANDS));
  }
  let planId = req.planId;
  let answer: Record<string, unknown> = { ok: false, error: 'Nothing to change' };
  for (const [i, commands] of chunks.entries()) {
    const part = chunks.length > 1 ? ` (${String(i + 1)}/${String(chunks.length)})` : '';
    const description = `${req.description.slice(0, 110)}${part}`;
    const outcome = await deps.tools.call('revise', { planId, commands, description });
    answer = await withPlan(deps, { outcome, analysisId: req.analysisId });
    if (answer['ok'] !== true || typeof answer['planId'] !== 'string') return answer;
    planId = answer['planId'];
  }
  return answer;
}
