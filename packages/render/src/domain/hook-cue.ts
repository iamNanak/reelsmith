import type { HookCount } from './hook-count.js';
import type { HookPosition } from './hook-preset-parts.js';

/**
 * What the hook binder (hook-binder.ts) hands the later stages for the one hook card cue
 * (decision 0013): the resolved preset, colours, position name and caption mode. The lines are
 * broken later, at load time, with the real font (hook-fill.ts); positioning (`position`) and
 * caption hiding (`captions`) are separate stages that read these fields.
 */
export type HookCaptions = 'hide' | 'show';

/** Where a cue is painted: behind the speaker cut-out (every style cue) or in front (the hook). */
export type CueLayer = 'back' | 'front';

/** The marker group a hook Lottie names its phases with: `hook.in`, `hook.hold`, `hook.out`. */
export const HOOK_MARKER_GROUP = 'hook';

/** The picture over the hook text: a Noto emoji (by code) or an image file the user named. */
export type HookImage =
  | { readonly kind: 'emoji'; readonly code: string }
  | { readonly kind: 'file'; readonly path: string };

export interface HookCue {
  /** Preset id in hooks.json; its Lottie is `StyleFiles.hookTemplates[preset]`. */
  readonly preset: string;
  /** The agent's text as written (`\n` forces a break); `captions.replace` is not applied. */
  readonly text: string;
  /** The palette name used: the plan's, else the preset's default; may be "captions". */
  readonly palette: string;
  /** `color:<name>` → '#RRGGBB', ready for injectSlots. */
  readonly colors: Readonly<Record<string, string>>;
  /** "auto" or one of `positions`' names. */
  readonly position: string;
  /** The preset's named block-centre y values, in the designer's order (for "auto"). */
  readonly positions: readonly HookPosition[];
  /** Hide captions while the hook shows, or show both (plan, else the preset's default). */
  readonly captions: HookCaptions;
  /** Line layers the preset has (`slot:line-1..maxLines`). */
  readonly maxLines: number;
  /** Distance between line centres in the designed `maxLines` case, design px. */
  readonly lineStepPx: number;
  /** Optional picture that pops in first, over the text. Absent when the slot has none. */
  readonly image?: HookImage;
  /** Optional big number that counts up while the card enters. Absent when the slot has none. */
  readonly count?: HookCount;
}
