import type { ThemeToken } from './display-list.js';

export interface ThemeFont {
  readonly family: string;
  readonly weight: number;
}

/**
 * The resolved reel theme. Render owns `colors` (viz only emits tokens); viz reads `fonts`.
 * A theme without fonts uses DEFAULT_VIZ_FONTS.
 */
export interface VizTheme {
  readonly id: string;
  readonly colors?: Readonly<Record<ThemeToken, string>>;
  readonly fonts?: {
    /** Big numbers and titles. */
    readonly display?: ThemeFont;
    /** Labels. */
    readonly body?: ThemeFont;
  };
}

export const DEFAULT_VIZ_FONTS = {
  display: { family: 'Inter', weight: 800 },
  body: { family: 'Inter', weight: 600 },
} as const satisfies Record<'display' | 'body', ThemeFont>;

export function displayFont(theme: VizTheme): ThemeFont {
  return theme.fonts?.display ?? DEFAULT_VIZ_FONTS.display;
}

export function bodyFont(theme: VizTheme): ThemeFont {
  return theme.fonts?.body ?? DEFAULT_VIZ_FONTS.body;
}

/** The theme for cards on a white stage: dark text, the key word on a yellow box. */
export const PAPER_THEME = 'paper';

export function onPaper(theme: VizTheme): boolean {
  return theme.id === PAPER_THEME;
}
