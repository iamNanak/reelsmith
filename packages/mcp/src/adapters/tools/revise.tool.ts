import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { revisePlan, stepRevision, type RevisionResult } from '../../application/revise-plan.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { textResult } from './tool-kit.js';

const REVISE_DESCRIPTION = `Change a saved plan with edit commands, as one undoable step. Translate the user's words into commands ("drop the part about my cat" → add_cut; "make it warmer" → set_grade) and pass the planId to change.
Ops and their fields:
- cuts: add_cut { cut: { id, range: { startMs, endMs } (source ms), reason: "dead-air" | "filler" | "retake" | "manual" } }, remove_cut { id }, retime_cut { id, range }
- captions: set_captions_enabled { enabled }, set_caption_emphasis { word, emphasized }, set_caption_override { word, text }, clear_caption_override { word }, set_caption_replace { from, to } (a dictionary fix applied everywhere the words are spoken, e.g. a misheard name: from "Wicked Club" to "Wiki Club"; also fixes featured text), clear_caption_replace { from }, set_caption_preset { preset } (an id from list_assets "caption presets"), set_caption_tweaks { tweaks: { lines?: "word" | { max: 1 | 2, chars: 8–28 }, sizePx?, bottomY?, uppercase?, pop?: { scale?, ms?, spacing?: "keep" | "full" } } } (merges over earlier tweaks, pop field by field; spacing "full" gives a popped word its full size, lines wrap sooner; the render checks style limits), clear_caption_tweaks
- style: swap_style { id, slots? }, set_style_slot { slot, value }, clear_style_slot { slot }
- visuals: add_visual { visual }, remove_visual { id }, update_visual { id, changes } (layout "split": visual in the top half, speaker below, hard cuts on its words; 9:16 and 1:1 only, else full-screen; one hook number for 2–5 s)
- camera: add_camera_move { move: { id, range, kind?, target?, scale? } } (kind "punch-in", "zoom", or the accents "punch" and "hit" on a stressed word), remove_camera_move { id }
- audio: set_music { music }, clear_music, add_sfx { sfx: { id, trackId, atMs, gainDb? } }, remove_sfx { id }
- look: set_grade { grade: { lutId, strength?, ranges? } } (ranges are kept unless given; [] removes them), clear_grade, set_canvases { canvases }
Commands run in order (a later one can address what an earlier one added). The new plan gets every plan_edit check; you get its planId, what changed, any warnings and the clip's history. Then render the new planId. undo and redo step through the history.`;

const STEP_DESCRIPTION = (verb: string): string =>
  `${verb} the clip's last revise. Pass the clip's current planId (the one revise, undo or redo returned last). Returns the plan it moved to (render that planId), what changed and the history. The history is saved, so it survives a restart.`;

export function registerReviseTools(server: McpServer, services: Services): void {
  server.registerTool(
    'revise',
    {
      title: 'Revise a plan',
      description: REVISE_DESCRIPTION,
      inputSchema: {
        planId: z
          .string()
          .min(1)
          .describe('planId to change (from plan_edit, revise, undo or redo)'),
        commands: z
          .array(z.looseObject({ op: z.string() }))
          .min(1)
          .max(30)
          .describe('Edit commands, each { op, …fields }'),
        description: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe('How the history should name this change, in the user’s words'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => outcomeResult(await revisePlan(services, args)),
  );
  for (const direction of ['undo', 'redo'] as const) {
    server.registerTool(
      direction,
      {
        title: direction === 'undo' ? 'Undo a revision' : 'Redo a revision',
        description: STEP_DESCRIPTION(direction === 'undo' ? 'Undo' : 'Redo'),
        inputSchema: { planId: z.string().min(1).describe("The clip's current planId") },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async ({ planId }) => outcomeResult(await stepRevision(services, { planId, direction })),
    );
  }
}

function outcomeResult(outcome: RevisionResult): CallToolResult {
  if (!outcome.ok) {
    return {
      ...textResult(formatIssues(outcome.error), { issues: outcome.error }),
      isError: true,
    };
  }
  const o = outcome.value;
  const lines = [
    `planId: ${o.planId} (was ${o.previousPlanId})`,
    `did: ${o.description}`,
    'changes:',
    ...o.changes.map((change) => `  ${change}`),
    ...(o.warnings.length === 0 ? [] : [formatIssues(o.warnings)]),
    'history:',
    ...o.history,
    'next: call render with this planId.',
  ];
  return textResult(lines.join('\n'), { ...o });
}
