// A first check of commands before they reach revise (which checks every field against its
// schema): a bounded array of objects whose op is one revise knows.
import type { PlanIssue } from '@reelsmith/schema';

/** The ops of the MCP revise tool (packages/mcp/src/domain/revise-commands.ts). */
export const REVISE_OPS: readonly string[] = [
  'add_cut',
  'remove_cut',
  'retime_cut',
  'set_captions_enabled',
  'set_caption_emphasis',
  'set_caption_override',
  'clear_caption_override',
  'set_caption_replace',
  'clear_caption_replace',
  'set_caption_preset',
  'set_caption_tweaks',
  'clear_caption_tweaks',
  'set_caption_translations',
  'set_caption_translation',
  'clear_caption_translation',
  'clear_caption_translations',
  'set_caption_translation_show',
  'swap_style',
  'set_style_slot',
  'clear_style_slot',
  'add_visual',
  'remove_visual',
  'update_visual',
  'add_camera_move',
  'remove_camera_move',
  'set_music',
  'clear_music',
  'add_sfx',
  'remove_sfx',
  'set_grade',
  'clear_grade',
  'set_canvases',
];

/** revise takes at most this many commands per step. */
export const MAX_COMMANDS = 30;

function issue(path: string, message: string): PlanIssue {
  return { severity: 'error', code: 'INVALID_COMMAND', path, message };
}

export function checkCommands(raw: unknown): PlanIssue[] {
  if (!Array.isArray(raw)) return [issue('commands', 'Commands must be a list.')];
  if (raw.length === 0 || raw.length > MAX_COMMANDS) {
    return [
      issue(
        'commands',
        `Between 1 and ${String(MAX_COMMANDS)} commands, not ${String(raw.length)}.`,
      ),
    ];
  }
  return raw.flatMap((command: unknown, i) => {
    const op =
      typeof command === 'object' && command !== null
        ? (command as { op?: unknown }).op
        : undefined;
    if (typeof op === 'string' && REVISE_OPS.includes(op)) return [];
    return [issue(`commands[${String(i)}].op`, `"${String(op)}" is not a revise op.`)];
  });
}
