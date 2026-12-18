import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { planEdit } from '../../application/plan-edit.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { brollPlanLines, hookPlanLines } from './hook-plan-look.js';
import { BILINGUAL_RULE } from './bilingual-guidance.js';
import { GUIDE_RULE } from './style-guides.js';
import { textResult } from './tool-kit.js';

const DESCRIPTION = `Check and save an edit plan (edit-plan version 1). Returns a planId to pass to render, plus any warnings.
If the plan has problems you get every problem at once (errors first), each with the path in the plan, a message and a hint; fix them all and call plan_edit again.
The plan must name the analysisId returned by analyze for the same clip. Words are referenced by their transcript index.
To fix a misheard or split phrase everywhere it is spoken (captions and featured text), add captions.replace: [{ from: "Wicked Club", to: "Wiki Club" }] (from = 1–6 transcript words, case and punctuation ignored); captions.overrides fixes one word index.
Besides cuts, captions and style, a plan may have: canvases (any of "9:16", "16:9", "1:1", "4:5", "4:3"; one file each), visuals (data visuals: { id, template, anchor: { startWord, endWord }, layout, data; data may carry actions: word-driven steps, see list_assets and the style guide }; find_visual_moments suggests them; layout "split" puts the visual in the top half with the speaker in the bottom half, cutting hard in and out on its words: 9:16 and 1:1 only (other canvases, or captions in the top half, show it full-screen), best for a hook number held 2–5 s, at most one per reel; layout "face-circle": the visual fills the top of the frame and the speaker sits in a circle at the bottom, captions between, cutting hard in and out like split, 9:16 and 4:5 only, captions too high for the strip under the board (a translation line, a bigger sizePx or smaller bottomY) draw it full-screen with FACE_CIRCLE_FALLBACK, a missing face track puts the circle on the upper middle; layout "top-card": a rounded card in the top third with the speaker full-frame under it, falling back to lower-plate or split if it would touch the face), camera.moves ({ id, range in source ms, kind "punch-in" | "zoom" | "punch" | "hit", target "face" or { x, y }, scale 1–2 }; "punch" and "hit" are short accents on one stressed word: range.startMs is the word's start, range.endMs 200–1500 ms later, scale punch 1.02–1.08 (default 1.04), hit 1.02–1.12 (default 1.06); a punch eases in 120 ms early, a hit lands on the frame; accents may sit inside a punch-in or zoom, never overlap each other, and work best 1 s or more apart; at most three punch-ins and three accents per reel; zooms are not capped), grade ({ lutId, strength 0–1, ranges? }: the base look for the whole reel; ranges [{ anchor: { startWord, endWord }, lutId, strength }] switch to another look on a span of words, fading in 0.5 s before the first word and out 0.5 s after the last; list them in word order, keep them 1 s or more apart and use one or two; for ranges with no base look use { lutId: "neutral", strength: 0 }), reframe ("face", the default: on a canvas narrower or shorter than the clip the crop follows the speaker's face, falling back to the centre with a REFRAME_NO_FACE_TRACK warning; "center": always the fixed centre crop), audio.sfx ([{ id, trackId, atMs in source ms, gainDb }]) style.profileId (from clone_style), broll ([{ id, path (a picture or video clip on this computer; ~ works), anchor: { startWord, endWord }, layout "full" | "fit" | "card" | "overlay" | "split-top" | "split-bottom" | "cutout" | "sequence" | "collage", focus? { x, y } 0–1, position? (overlay: "auto" | "upper" | "lower"), transition? (list_assets names them), sound? (an SFX id or "none"), extraPaths? (split-top and sequence take pictures only; split-top: up to 3 more top pictures; sequence: 1–11 more; collage: 1–3 more pictures or clips, tiles appear in turn above the captions on black, a clip plays from trimStartMs as its tile appears), holdMs? (with extraPaths: 600–5000 ms a picture, default an even share), trimStartMs? (video only: where in the clip it starts) }]: the user's own photos and video clips over those words; clip sound is muted, GIFs loop, a clip shorter than its words holds its last frame; at least 0.6 s each, never overlapping each other or a visual; "split-top" is the hook layout: the most striking picture in the top half, the speaker in the bottom half (9:16 and 1:1), it may share the hook card's time, and with extraPaths the top changes in turn, the first change by 2 s; "sequence" shows its pictures one at a time, full width on white, letterbox bars trimmed, never blown up past 1.3x (a big count, "1.2 million images"); a picture blown up past 1.3x elsewhere is warned (BROLL_UPSCALED); other covering layouts wait for the hook) and, when the style lists hook presets, a hook card over the opening seconds: style.slots.hook { text (a headline promising the payoff, ≤ 60 characters, no emoji), preset?, palette?, position? ("auto" or a named one), untilWord? (the card ends when this word ends), captions? ("hide" | "show") }. list_assets lists the template, LUT, sound and profile ids. Talking-head limits come back as warnings: the face on screen 65 % of the reel or more, full-screen visuals 25 % or less, at most 3 visuals, 2 s of face between cutaways, nothing over the first second, real look-aways (over 0.5 s or 12°) covered, captions clear of the TikTok, Reels and Shorts UI. To change a saved plan, prefer revise (it keeps an undo history).
${BILINGUAL_RULE}
${GUIDE_RULE}`;

function brandLines(rules: readonly { from: string; to: string }[]): string[] {
  if (rules.length === 0) return [];
  const listed = rules.map((rule) => `"${rule.from}" → "${rule.to}"`).join(', ');
  return [
    `brand vocabulary: added captions.replace ${listed} (to keep a word as transcribed, remove its term with brand_vocabulary)`,
  ];
}

/** The reply for a saved plan: id, brand rules, warnings, hook and B-roll look times. */
async function savedLines(
  services: Services,
  outcome: {
    planId: string;
    brandRules: readonly { from: string; to: string }[];
    warnings: Parameters<typeof formatIssues>[0];
  },
): Promise<string[]> {
  const lines = [`planId: ${outcome.planId}`, ...brandLines(outcome.brandRules)];
  if (outcome.warnings.length > 0) lines.push(formatIssues(outcome.warnings));
  lines.push(...(await hookPlanLines(services, outcome.planId)));
  lines.push(...(await brollPlanLines(services, outcome.planId)));
  lines.push('next: call render with this planId.');
  return lines;
}

export function registerPlanEditTool(server: McpServer, services: Services): void {
  server.registerTool(
    'plan_edit',
    {
      title: 'Check and save an edit plan',
      description: DESCRIPTION,
      inputSchema: {
        plan: z
          .union([z.record(z.string(), z.unknown()), z.string()])
          .describe('The edit plan as a JSON object (preferred) or a JSON string'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ plan }) => {
      const outcome = await planEdit(services, plan);
      if (!outcome.ok) {
        return {
          ...textResult(formatIssues(outcome.issues), { issues: outcome.issues }),
          isError: true,
        };
      }
      const lines = await savedLines(services, outcome);
      return textResult(lines.join('\n'), {
        planId: outcome.planId,
        warnings: outcome.warnings,
        ...(outcome.brandRules.length === 0 ? {} : { brandRules: outcome.brandRules }),
      });
    },
  );
}
