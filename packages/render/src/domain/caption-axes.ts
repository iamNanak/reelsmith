/**
 * The three independent caption axes: how many lines a page holds, what sits behind the text
 * (treatment) and how the spoken word is marked (highlight). Pure types and limits.
 */
export type LineRule =
  | { readonly kind: 'lines'; readonly max: 1 | 2; readonly chars: number }
  | { readonly kind: 'word' };

export type Treatment =
  | { readonly kind: 'none' | 'soft' | 'strong' | 'outline' }
  | { readonly kind: 'glow'; readonly color: string; readonly blurPx: number }
  | {
      readonly kind: 'box';
      /** `line`: one plate per line; `block`: one per page; `word`: one per word. */
      readonly shape: 'line' | 'block' | 'word';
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

/** A pop's shape: `bump` (absent) grows and settles back; `slam` starts at its peak and settles. */
export type PopCurve = 'bump' | 'slam';

export const POP_CURVES: readonly PopCurve[] = ['bump', 'slam'];

export type Highlight =
  | { readonly kind: 'none' | 'colour' | 'reveal' }
  | { readonly kind: 'box'; readonly color: string }
  | { readonly kind: 'karaoke'; readonly upcomingColor: string }
  | {
      readonly kind: 'pop';
      readonly scale: number;
      readonly ms: number;
      readonly spacing?: PopSpacing;
      readonly curve?: PopCurve;
    }
  | { readonly kind: 'fill' }
  | { readonly kind: 'marker'; readonly color: string; readonly ms: number }
  | {
      readonly kind: 'build';
      readonly ms: number;
      readonly risePx: number;
      /** Blur-in: the word starts this blurred and sharpens as it fades in; absent: none. */
      readonly blurPx?: number;
    }
  | { readonly kind: 'keyword'; readonly style: 'colour' }
  | {
      readonly kind: 'keyword';
      readonly style: 'pill';
      readonly color: string;
      /** A hand-made shape behind the key word instead of the rounded pill; absent: the pill. */
      readonly shape?: PillShape;
      /** How long the shape takes to grow in, set (300 by default) only when `shape` is. */
      readonly ms?: number;
    };

/** Shapes a keyword pill can take: a skewed highlighter bar, a torn tape strip, a brush stroke. */
export type PillShape = 'highlighter' | 'tape' | 'brush';

export const PILL_SHAPES: readonly PillShape[] = ['highlighter', 'tape', 'brush'];

/** A shape's grow-in length when the preset names a shape but no `ms`. */
export const DEFAULT_SHAPE_MS = 300;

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
  glowBlurPx: [4, 40],
  markerMs: [80, 400],
  buildMs: [120, 600],
  buildRisePx: [0, 40],
  buildBlurPx: [1, 24],
  wobbleDeg: [0.5, 3],
  wobblePx: [0, 8],
  emphasisScale: [1.05, 1.3],
  shapeMs: [120, 600],
} as const;

/** A fixed tilt and vertical nudge per word (a hand-made look); the engine picks the pattern. */
export interface Wobble {
  readonly deg: number;
  readonly px: number;
}

/** A left-to-right gradient fill for emphasis words. */
export interface Gradient {
  readonly from: string;
  readonly to: string;
}

/** Highlights that draw words only once they are said. */
export function revealsWords(highlight: Highlight): boolean {
  return highlight.kind === 'reveal' || highlight.kind === 'build';
}

/** Most lines a page may show; one word at a time is one line. */
export function maxLinesOf(rule: LineRule): number {
  return rule.kind === 'word' ? 1 : rule.max;
}
