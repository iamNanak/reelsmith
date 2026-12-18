import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { findIcons } from '@reelsmith/viz';
import { z } from 'zod';
import { textResult } from './tool-kit.js';

const DESCRIPTION = `Look up Lucide icons and emoji that show an idea, from a few plain words ("money", "rocket launch", "time is money"; common Hinglish words like paisa work too). Returns up to 6 icons as \`icon:<name>\` with their search tags, and up to 3 emoji as \`emoji:<character>\`. Nothing is drawn or saved.
Call it when you want a visual's glyph (an icon or emoji drawn beside its text, for example key-word's glyph field) and do not know the exact icon name: guessed names fail plan_edit. Copy a returned \`icon:...\` or \`emoji:...\` string into the glyph field, then check it with plan_edit or revise. Emoji glyphs need the emoji pack from list_assets and install_assets.`;

const NEXT =
  'next: put one in a visual\'s glyph field (e.g. key-word { "glyph": "icon:rocket" }) and check it with plan_edit or revise.';

export function registerFindIconTool(server: McpServer): void {
  server.registerTool(
    'find_icon',
    {
      title: 'Find an icon or emoji',
      description: DESCRIPTION,
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe('what the icon should show, in plain words, e.g. "money" or "rocket launch"'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ query }) => {
      const { icons, emojis } = findIcons(query);
      const emojiLine = emojis.length === 0 ? [] : [`emoji: ${emojis.join(' ')}`];
      const lines =
        icons.length === 0
          ? [
              `no icon matched "${query}"; try a simpler English word (money, time, growth) or an emoji`,
              ...emojiLine,
              ...(emojis.length === 0 ? [] : [NEXT]),
            ]
          : [
              `query: ${query}`,
              `icons (${String(icons.length)}):`,
              ...icons.map((i) => `  ${i.glyph} (tags: ${i.tags.join(', ')})`),
              ...emojiLine,
              NEXT,
            ];
      return textResult(lines.join('\n'), { query, icons, emojis });
    },
  );
}
