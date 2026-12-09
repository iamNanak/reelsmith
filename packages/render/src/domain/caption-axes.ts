/**
 * The three independent caption axes: how many lines a page holds, what sits behind the text
 * (treatment) and how the spoken word is marked (highlight). Pure types and limits.
 */
export type LineRule =
  | { readonly kind: 'lines'; readonly max: 1 | 2; readonly chars: number }
  | { readonly kind: 'word' };

export type Treatment =
  | { readonly kind: 'none' | 'soft' | 'strong' | 'outline' }
  | {
      readonly kind: 'box';
      readonly shape: 'line' | 'block';
      readonly color: string;
      readonly radiusPx: number;
      readonly padX: number;
      readonly padY: number;
    };

/**
 * How a popped word meets its neighbours: `keep` (the default when absent) caps its growth so a
 * share of the word gap stays clear; `full` lays words out with room for the full peak.
 */
export type PopSpacing = 'keep' | 'full';

export const POP_SPACINGS: readonly PopSpacing[] = ['keep', 'full'];

export type Highlight =
  | { readonly kind: 'none' | 'colour' | 'reveal' }
  | { readonly kind: 'box'; readonly color: string }
  | { readonly kind: 'karaoke'; readonly upcomingColor: string }
  | {
      readonly kind: 'pop';
      readonly scale: number;
      readonly ms: number;
      readonly spacing?: PopSpacing;
    }
  | { readonly kind: 'keyword'; readonly style: 'colour' }
  | { readonly kind: 'keyword'; readonly style: 'pill'; readonly color: string };

/**
 * A style's second-line (translation) look, in design pixels. There is no default design: a style
 * or preset without a `translation` block has none (CaptionDesign.translation is undefined).
 */
export interface TranslationDesign {
  readonly sizePx: number;
  readonly lineHeight: number;
  readonly gapPx: number;
  readonly maxLines: 1 | 2 | 3;
  readonly color: string;
  readonly uppercase: boolean;
  /** Font family of the style's own font; absent: the same fallback chain as the main line. */
  readonly fontFamily?: string;
}

export const DEFAULT_LINE_RULE: LineRule = { kind: 'lines', max: 2, chars: 18 };

export const CAPTION_LIMITS = {
  lineMax: [1, 2],
  chars: [8, 28],
  popScale: [1.05, 1.2],
  popMs: [120, 300],
  maxSizePx: 160,
  translationMaxLines: [1, 3],
  translationLineHeight: [0.8, 2.5],
  translationGapPx: [0, 240],
} as const;

/** Most lines a page may show; one word at a time is one line. */
export function maxLinesOf(rule: LineRule): number {
  return rule.kind === 'word' ? 1 : rule.max;
}
