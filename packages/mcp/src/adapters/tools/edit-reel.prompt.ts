import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import type { StyleInfo } from '../../ports/catalog.port.js';
import { bilingualPromptLine } from './bilingual-guidance.js';
import { guideLines } from './style-guides.js';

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
