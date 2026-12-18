import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { revisePlan, stepRevision, type RevisionResult } from '../../application/revise-plan.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { brollPlanLines, hookPlanLines } from './hook-plan-look.js';
import { textResult } from './tool-kit.js';

const REVISE_DESCRIPTION = `Change a saved plan with edit commands, as one undoable step. Translate the user's words into commands ("drop the part about my cat" → add_cut; "make it warmer" → set_grade) and pass the planId to change.
Ops and their fields:
- cuts: add_cut { cut: { id, range: { startMs, endMs } (source ms), reason: "dead-air" | "filler" | "retake" | "manual" } }, remove_cut { id }, retime_cut { id, range }
- captions: set_captions_enabled { enabled }, set_caption_emphasis { word, emphasized }, set_caption_override { word, text }, clear_caption_override { word }, set_caption_replace { from, to } (a dictionary fix applied everywhere the words are spoken, e.g. a misheard name: from "Wicked Club" to "Wiki Club"; also fixes featured text), clear_caption_replace { from }, set_caption_preset { preset } (an id from list_assets "caption presets"), set_caption_tweaks { tweaks: { lines?: "word" | { max: 1 | 2, chars: 8–28 }, sizePx?, bottomY?, uppercase?, pop?: { scale?, ms?, spacing?: "keep" | "full" } } } (merges over earlier tweaks, pop field by field; spacing "full" gives a popped word its full size, lines wrap sooner; the render checks style limits), clear_caption_tweaks
- translated second line (only when the user asks; you write the text): set_caption_translations { lang, segments: [{ startWord, endWord, text }], show? } (replaces all; without show keeps the current show), set_caption_translation { startWord, endWord, text, lang? } (adds one, or changes the text of the same range; lang only for the first), clear_caption_translation { startWord }, clear_caption_translations, set_caption_translation_show { show } (false: subtitle file only, nothing drawn)
- style: swap_style { id, slots? } (keeps the slots; a hook preset, palette or position the new style lacks falls back to its default with a HOOK_PRESET_FALLBACK warning), set_style_slot { slot, value }, clear_style_slot { slot }. Hook card: "change the hook text" → set_style_slot { slot: "hook", value: { text: "3 mistakes I made", preset?, palette?, position?, untilWord?, captions? } } (send the whole hook; names from list_assets "hook presets"; no emoji); "remove the hook" → clear_style_slot { slot: "hook" }
- visuals: add_visual { visual }, remove_visual { id }, update_visual { id, changes } (layout "split": visual in the top half, speaker below, hard cuts on its words; 9:16 and 1:1 only, else full-screen; one hook number for 2–5 s; "face-circle": visual on top, speaker in a circle below, 9:16 and 4:5 only, full-screen when captions sit too high (FACE_CIRCLE_FALLBACK); "top-card": rounded card in the top third over the full-frame speaker)
- camera: add_camera_move { move: { id, range, kind?, target?, scale? } } (kind "punch-in", "zoom", or the accents "punch" and "hit" on a stressed word), remove_camera_move { id }
- motion: auto_motion { intensity?: "subtle" | "normal" | "punchy" } (default "normal"; use it on every talking-head reel unless the user wants a still frame): fills the gaps between your own camera moves with punch-ins and zooms in turn, one per 4–6 s beat, adds punch/hit accents on featured, emphasised and number words up to the plan's three, and a quiet whoosh on the hook card, hard cuts and (normal, punchy) featured cards. Its items get "auto-" ids; running it again replaces only those, never your own moves or sounds. "Less movement" → intensity "subtle"; "more energy" → "punchy"; "no zooms" → undo it
- audio: set_music { music }, clear_music, add_sfx { sfx: { id, trackId, atMs, gainDb? } }, remove_sfx { id }
- B-roll (the user's own picture or video clip over the words they name): add_broll { broll: { id, path, anchor: { startWord, endWord }, layout: "full" | "fit" | "card" | "overlay" | "split-top" | "split-bottom" | "cutout" | "sequence" | "collage", focus?, position?, transition?, sound?, extraPaths? (split-top and sequence take pictures only; split-top: up to 3 more top pictures; sequence: 1–11 more, one at a time; collage: 1–3 more pictures or clips in a grid, 2–4 in all), holdMs? (600–5000), trimStartMs? (video only: where the clip starts) } }, remove_broll { id }, update_broll { id, changes } ("swap the photo" → changes: { path }; "start the clip later" → changes: { trimStartMs }; path takes ~, file:// and Windows paths like plan_edit). update_broll cannot clear an optional field (focus, position, transition, sound, trimStartMs): remove_broll and add_broll it again without that field.
- Stages (the speaker cut out on plain white, documentary look; needs person masks): add_stage { stage: { id, anchor: { startWord, endWord }, speaker?: { position: "center" | "right" | "left", scale 0.3–1 }, backdrop?: "white" | "broll" | "speaker" } } (absent speaker: the engine alternates centre 60 % and right 45 %; backdrop "white" is the default; "broll" (opt-in) blurs the nearest picture, else the speaker's own frame), remove_stage { id }. source_broll returns add_stage for each documentary card that is ready.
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
    (args) => outcomeResult(services, revisePlan(services, args)),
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
      ({ planId }) => outcomeResult(services, stepRevision(services, { planId, direction })),
    );
  }
}

async function outcomeResult(
  services: Services,
  pending: Promise<RevisionResult>,
): Promise<CallToolResult> {
  const outcome = await pending;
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
    ...(await hookPlanLines(services, o.planId)),
    ...(await brollPlanLines(services, o.planId)),
    'next: call render with this planId.',
  ];
  return textResult(lines.join('\n'), { ...o });
}
