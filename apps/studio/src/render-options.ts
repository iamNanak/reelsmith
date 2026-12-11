// render's sound and look options (render tool: enhanceAudio, censor, emojis, transitions,
// autoColour). They are not plan fields, so the studio keeps them per clip and sends them on
// every render.
import { featureApi } from './feature-api.js';
import type { Store } from './store.js';

export const ENHANCE_LEVELS = ['off', 'light', 'standard', 'strong'] as const;
export const TRANSITION_CHOICES = [
  'none',
  'auto',
  'flash-white',
  'flash-black',
  'blur',
  'push',
  'zoom-through',
  'glitch',
] as const;

export interface CensorOptions {
  readonly mode: 'bleep' | 'mute';
  readonly words: readonly string[];
  readonly defaultList: boolean;
}

export interface RenderOptions {
  readonly enhanceAudio?: (typeof ENHANCE_LEVELS)[number];
  readonly censor?: CensorOptions;
  readonly emojis?: 'off' | 'auto';
  readonly emojiOverrides?: readonly { readonly word: number; readonly emoji: string | null }[];
  readonly transitions?: (typeof TRANSITION_CHOICES)[number];
  readonly autoColour?: 'off' | 'on';
  readonly colourStrength?: number;
}

const ENHANCE_WORDS: Readonly<Record<string, string>> = {
  light: 'Voice cleaned lightly',
  standard: 'Voice cleaned (standard)',
  strong: 'Voice cleaned strongly (noisy room)',
};

/** The options in plain words, one line each; empty when everything is off. */
export function optionLines(o: RenderOptions): string[] {
  return [
    ENHANCE_WORDS[o.enhanceAudio ?? 'off'],
    o.censor === undefined ? undefined : censorLine(o.censor),
    emojiLine(o),
    transitionLine(o),
    o.autoColour === 'on'
      ? `Auto colour at ${String(Math.round((o.colourStrength ?? 0.7) * 100))}%`
      : undefined,
  ].filter((line): line is string => line !== undefined);
}

function emojiLine(o: RenderOptions): string | undefined {
  const pinned = o.emojiOverrides?.length ?? 0;
  if (o.emojis !== 'auto' && pinned === 0) return undefined;
  const hand = pinned > 0 ? ` (${String(pinned)} set by hand)` : '';
  return `Emoji pops ${o.emojis === 'auto' ? 'on' : 'pinned only'}${hand}`;
}

function transitionLine(o: RenderOptions): string | undefined {
  if (o.transitions === undefined || o.transitions === 'none') return undefined;
  return `Transitions: ${o.transitions === 'auto' ? 'chosen per cut' : o.transitions}`;
}

function censorLine(c: CensorOptions): string {
  const how = c.mode === 'mute' ? 'Muted' : 'Bleeped';
  const list = c.defaultList ? 'curse words' : 'only your words';
  const extra = c.words.length === 0 ? '' : ` + ${String(c.words.length)} of yours`;
  return `${how}: ${list}${extra}`;
}

/** Drops the keys that are off, so a plain render sends nothing extra. */
export function withoutDefaults(o: RenderOptions): RenderOptions {
  const off: Record<string, (value: unknown) => boolean> = {
    enhanceAudio: (v) => v === 'off',
    emojis: (v) => v === 'off',
    emojiOverrides: (v) => Array.isArray(v) && v.length === 0,
    transitions: (v) => v === 'none',
    autoColour: () => o.autoColour !== 'on',
    colourStrength: () => o.autoColour !== 'on',
  };
  const kept = Object.entries(o).filter(([k, v]) => v !== undefined && off[k]?.(v) !== true);
  const out: RenderOptions = Object.fromEntries(kept);
  return out;
}

export async function loadRenderOptions(store: Store): Promise<void> {
  const id = store.get().analysis?.id;
  if (id === undefined) return;
  const answer = await featureApi.renderOptions(id).catch(() => undefined);
  if (store.get().analysis?.id === id) store.set({ renderOptions: answer?.options ?? {} });
}

/** Changes the options at once (the panels redraw) and saves them for this clip. */
export function setRenderOptions(
  store: Store,
  patch: { readonly [K in keyof RenderOptions]?: RenderOptions[K] | undefined },
): void {
  const id = store.get().analysis?.id;
  const next = withoutDefaults({ ...store.get().renderOptions, ...patch } as RenderOptions);
  store.set({ renderOptions: next });
  if (id !== undefined) void featureApi.saveRenderOptions(id, next).catch(() => undefined);
}
