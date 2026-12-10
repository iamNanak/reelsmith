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
  '2. Find the beats (hook, stakes, body, twist, CTA) in the transcript. Plan one featured cue per beat (about one every 4–6 s) on numbers, names and stressed words, never on glue words. Emphasise the hook word, numbers, names and the CTA keyword. Fix every misheard name with captions.replace after checking its real spelling.',
  '3. On a reel over 30 s add ducked CC0 music, a punch-in on the hook and on the twist, up to three accents, and at most one sound effect; list_assets has the ids.',
  "3b. On a reel over 20 s add B-roll, plan first: plan_broll (analysisId, planId) and show its table to the user; wait for their approval (they may drop beats or pick alternatives). Then source_broll with the approved beats: pass the public url for each receipt beat (find the real post or story; if it cannot be fetched, ask the user for the text or skip, never write it) and data for graphics that need it, from the speaker's words only. revise with its add_visual commands; give picture beats a stricter query (the setting and the thing), look at every preview and pick only a picture that shows what is said (none fits: skip), then get_broll. Keep personal opinions on the speaker, and never cover the first 2 s (the hook).",
  '4. plan_edit. Fix every warning it returns (EMPHASIS_GLUE_WORD, FEATURED_SPARSE, FEATURED_GLUE_WORD, MUSIC_MISSING, CAMERA_MISSING, LIKELY_MISHEARD and the rest), or tell the user why you kept it.',
  "5. render, then check_broll (planId, jobId): fix every cover that shows the speaker and every rhythm warning, and look at the contact sheet for wrong pictures and text that does not fit. Then review: look at the first frame and the middle of every featured cue (render's reply gives the times) and at caption changes next to cues; check each frame against the guide's section 5 list; fix with revise; render again. Stop after 2 review rounds.",
  '6. Hand over: the file, what you checked, what you could not check, and the three changes you would make next.',
];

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
