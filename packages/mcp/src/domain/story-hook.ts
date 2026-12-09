import type { HookPresetInfo } from '../ports/catalog.port.js';

/** Any emoji: hook text may not have one in v1 (decision 0013, the Lottie player has no fallback). */
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
/** Trailing marks that read badly once a title is shortened at a word. */
const DANGLING = /[\s,;:–—-]+$/u;

/**
 * The hook card a story's starter plan starts with (decision 0013): the title as the hook text,
 * when the style has hook presets. Too long for the default preset's `maxChars` → shortened at
 * the last whole word. No hook when there is no title, the title has an emoji, or its first
 * word alone is too long. Only the text is written, so the style's defaults choose the rest.
 */
export function storyHook(
  title: string | undefined,
  hookPresets: readonly HookPresetInfo[],
): { readonly text: string } | undefined {
  const preset = hookPresets.find((p) => p.isDefault) ?? hookPresets[0];
  const text = title?.trim().replace(/\s+/gu, ' ') ?? '';
  if (preset === undefined || text === '' || EMOJI.test(text)) return undefined;
  const fitted = fitAtWord(text, preset.maxChars);
  return fitted === '' ? undefined : { text: fitted };
}

/** Characters as a reader counts them (grapheme clusters), so "é" or "क्ष" counts once. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function fitAtWord(text: string, maxChars: number): string {
  const chars = Array.from(GRAPHEMES.segment(text), (part) => part.segment);
  if (chars.length <= maxChars) return text;
  const head = chars.slice(0, maxChars + 1).join('');
  const cut = head.lastIndexOf(' ');
  return cut <= 0 ? '' : head.slice(0, cut).replace(DANGLING, '');
}
