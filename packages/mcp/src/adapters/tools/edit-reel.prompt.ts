import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import type { StyleInfo } from '../../ports/catalog.port.js';
import { bilingualPromptLine } from './bilingual-guidance.js';
import { guideLines } from './style-guides.js';

/** The craft steps the guide asks for, made concrete so an agent working alone gets them right. */
const WORKFLOW = [
  'How to work:',
  '1. analyze the clip. Read its hints: featured-word candidates per beat, caption emphasis candidates and possibly misheard names.',
  "2. Find the beats (hook, stakes, body, twist, CTA) in the transcript. Plan one featured cue per beat (about one every 4–6 s) on numbers, names and stressed words, never on glue words. Emphasise the hook word, numbers, names and the CTA keyword. Fix every misheard name with captions.replace after checking its real spelling; when it is the user's own product or brand, also save it with brand_vocabulary so every later reel spells it right.",
  "3. Pick captions.preset to suit the talk (the guide's caption preset list says which; leave it out for the default). Presets that style only emphasis words need captions.emphasis.",
  '4. On a reel over 30 s add ducked CC0 music, a punch-in on the hook and on the twist, up to three accents, and at most one sound effect; list_assets has the ids.',
  '4b. For a social look, render with emojis "auto" (install_assets emoji:noto first; pin or drop single pops with emojiOverrides), transitions "auto" when the plan has cuts, and autoColour "on" when the light is off (a colour cast, too dark); these are render options, not plan fields.',
  '4c. On a reel over 20 s add picture B-roll by default: find_broll (analysisId, planId), pick 3–5 pictures that truly show the words (skip weak matches), get_broll (with the planId), then revise with its add_visual commands. Never cover the first 2 s (the hook); keep pictures at least 4 s apart.',
  '5. plan_edit. Fix every warning it returns (EMPHASIS_GLUE_WORD, FEATURED_SPARSE, FEATURED_GLUE_WORD, MUSIC_MISSING, CAMERA_MISSING, LIKELY_MISHEARD and the rest), or tell the user why you kept it. Then call revise with [{ op: "auto_motion" }] (intensity "normal"; "subtle" or "punchy" when the user asks for calmer or more energy): it fills the rest of the reel with punch-ins, zooms, accents and whooshes around your own moves, so the frame is never still for long. Render its planId.',
  '6. render. Pass enhanceAudio "standard" when the voice has hiss, low rumble or harsh "s" sounds (a phone or laptop mic; "strong" for a noisy room), and censor when the user wants curse words bleeped (it also masks them in the captions; add their own words to censor.words). Say which you used.',
  "7. Review: look at the first frame and the middle of every featured cue (render's reply gives the times) and at caption changes next to cues; check each frame against the guide's section 5 list. render's warnings OUTPUT_BLACK_LEAD, OUTPUT_BLACK, OUTPUT_FROZEN, OUTPUT_SILENCE, OUTPUT_LETTERBOX and CUT_IN_SOUND name times in the reel: look at each one (a CUT_IN_SOUND cut usually needs moving into the pause). Fix with revise; render again. Stop after 2 review rounds.",
  '8. Hand over: the file, what you checked, what you could not check, and the three changes you would make next.',
];

const BROLL_PROMPT_LINE =
  'If I give you my own photos, add them as broll in the plan (plan_edit lists the fields; list_assets names the transitions); video clips are not supported yet.';

/** The named style, else the first one with a guide, else the first one installed. */
function chooseStyle(styles: readonly StyleInfo[], styleId?: string): StyleInfo | undefined {
  if (styleId !== undefined) {
    return styles.find((style) => style.id === styleId);
  }
  return styles.find((style) => style.guide !== undefined) ?? styles[0];
}

function askText(style: StyleInfo | undefined, args: { clipPath?: string; styleId?: string }) {
  const what =
    args.clipPath === undefined
      ? 'Make me a reel. Ask me for the clip (or a topic or script for a story).'
      : `Edit my clip ${args.clipPath} into a finished reel.`;
  if (style === undefined) {
    const named =
      args.styleId === undefined ? 'No style is installed' : `No style "${args.styleId}"`;
    return `${what}\n${named}; call list_assets to see the styles.`;
  }
  return [
    `${what} Use the ${style.id} style (${style.title}).`,
    bilingualPromptLine(style),
    BROLL_PROMPT_LINE,
    'Follow the planning guide below for every step, including its check of the render with look.',
    ...WORKFLOW,
    ...guideLines(style),
  ].join('\n');
}

/** `edit_reel`: one command that starts an edit with the style's planning guide loaded. */
export function registerEditReelPrompt(server: McpServer, services: Services): void {
  server.registerPrompt(
    'edit_reel',
    {
      title: 'Edit a reel with a style guide',
      description:
        "Start a reel edit with the style's planning guide loaded (default: the first style with a guide).",
      argsSchema: {
        clipPath: z.string().optional().describe('Absolute path to the clip (optional)'),
        styleId: z.string().optional().describe('Style id, e.g. "mural" (optional)'),
      },
    },
    async ({ clipPath, styleId }) => {
      const style = chooseStyle(await services.styles.listStyles(), styleId);
      const args = {
        ...(clipPath === undefined ? {} : { clipPath }),
        ...(styleId === undefined ? {} : { styleId }),
      };
      return {
        messages: [{ role: 'user', content: { type: 'text', text: askText(style, args) } }],
      };
    },
  );
}
