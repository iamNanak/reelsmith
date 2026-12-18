import { TRANSITION_KINDS, type TransitionMode } from '@reelsmith/render';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { emojiCode, packEmojis } from '@reelsmith/viz';

/**
 * The social look a render can add on top of the plan: emoji pops, cut transitions and auto
 * colour correction. Render options, not plan fields (the plan schema is unchanged); every
 * one is off by default, so a plain render stays exactly as before.
 */
export interface RenderLook {
  readonly emojis?: 'off' | 'auto';
  /** The agent's say on single words: this emoji, or null for none. */
  readonly emojiOverrides?: readonly { readonly word: number; readonly emoji: string | null }[];
  /** "auto" (default): above the captions; "caption": at the end of the word's caption line. */
  readonly emojiPlacement?: 'auto' | 'caption';
  readonly transitions?: TransitionMode;
  readonly autoColour?: 'off' | 'on';
  /** 0–1, default DEFAULT_COLOUR_STRENGTH. */
  readonly colourStrength?: number;
}

export const TRANSITION_MODES = ['none', 'auto', ...TRANSITION_KINDS] as const;

/** Subtle enough for skin and a lit room's mood, still a visible fix. */
export const DEFAULT_COLOUR_STRENGTH = 0.7;

type EmojiPart = Pick<RenderLook, 'emojis' | 'emojiOverrides' | 'emojiPlacement'>;

/** Emojis on, their overrides, and the placement only when it is "caption" (auto is the default). */
function emojiPart(look: RenderLook): EmojiPart {
  const overrides = look.emojiOverrides ?? [];
  if (look.emojis !== 'auto' && overrides.length === 0) return {};
  return {
    emojis: 'auto',
    ...(overrides.length === 0 ? {} : { emojiOverrides: overrides }),
    ...(look.emojiPlacement === 'caption' ? { emojiPlacement: 'caption' } : {}),
  };
}

function colourPart(look: RenderLook): Pick<RenderLook, 'autoColour' | 'colourStrength'> {
  if (look.autoColour !== 'on') return {};
  return { autoColour: 'on', colourStrength: look.colourStrength ?? DEFAULT_COLOUR_STRENGTH };
}

/** The look with every default dropped; empty when it changes nothing. Overrides turn emojis on. */
export function activeLook(look: RenderLook): RenderLook {
  const transitions = look.transitions ?? 'none';
  return {
    ...emojiPart(look),
    ...(transitions === 'none' ? {} : { transitions }),
    ...colourPart(look),
  };
}

/**
 * The render job's key: the planId alone for a plain render (so earlier jobs are reused as
 * before), else the planId plus the active look, so another look is another render.
 */
export function renderKey(planId: string, look: RenderLook): string {
  const active = activeLook(look);
  return Object.keys(active).length === 0 ? planId : `${planId}#${JSON.stringify(active)}`;
}

function emojiWords(active: RenderLook): string | undefined {
  if (active.emojis === undefined) return undefined;
  return active.emojiPlacement === 'caption' ? 'emoji pops beside the captions' : 'emoji pops';
}

/** One line for the reply: what the look added, or undefined when it adds nothing. */
export function lookLine(look: RenderLook | undefined): string | undefined {
  const active = activeLook(look ?? {});
  const parts = [
    emojiWords(active),
    active.transitions === undefined ? undefined : `${active.transitions} transitions`,
    active.autoColour === undefined ? undefined : `auto colour at ${String(active.colourStrength)}`,
  ].filter((part): part is string => part !== undefined);
  return parts.length === 0 ? undefined : `look: ${parts.join(', ')}`;
}

const glyph = (code: string): string =>
  String.fromCodePoint(...code.split('_').map((cp) => Number.parseInt(cp, 16)));

/**
 * Checks the look's emoji overrides against the emoji pack and writes each as its code point
 * (`🔥` → `1f525`); EMOJI_UNKNOWN names the first emoji the pack does not have.
 */
export function checkLook(look: RenderLook): Result<RenderLook, EngineError> {
  const known = new Set(packEmojis());
  const overrides: { word: number; emoji: string | null }[] = [];
  for (const override of look.emojiOverrides ?? []) {
    const code = override.emoji === null ? null : emojiCode(override.emoji);
    if (code === undefined || (code !== null && !known.has(code))) {
      const choices = [...known].map(glyph).join(' ');
      return err(
        engineError(
          'EMOJI_UNKNOWN',
          `The emoji "${override.emoji ?? ''}" for word ${String(override.word)} is not in the emoji pack.`,
          `Use one of: ${choices} (or null for no emoji on that word).`,
        ),
      );
    }
    overrides.push({ word: override.word, emoji: code });
  }
  return ok(look.emojiOverrides === undefined ? look : { ...look, emojiOverrides: overrides });
}
