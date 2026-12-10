// Caption rules style:check adds on top of render's own captions.json checks:
// - text (incl. the translation line) that can sit on a plate or pill must reach WCAG contrast 4.5 : 1 against it;
// - the caption font must fit the caption band's bound: hhea ascender at most 1.5 em, and
//   ascender + |descender| at most 1.8 em.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CAPTION_FONT_BOUND_EM,
  readLineMetrics,
  type LineMetrics,
  type StyleFiles,
} from '@reelsmith/render';
import { verdict, type CheckResult } from '../golden/harness/checks/check-result.js';

const MIN_CONTRAST = 4.5;

type PresetSet = NonNullable<StyleFiles['captions']>;
type Design = NonNullable<ReturnType<PresetSet['presets']['get']>>['design'];

/** One text colour on one background, named for the message. */
interface Pair {
  readonly field: string;
  readonly text: string;
  readonly under: 'plate' | 'pill';
  readonly back: string;
}

/** '#RRGGBB' or '#RRGGBBAA' as 0–255 channels and an alpha of 0–1 (1 without alpha digits). */
function channels(hex: string): { rgb: number[]; alpha: number } {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  const alpha = hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1;
  return { rgb: [(value >> 16) & 255, (value >> 8) & 255, value & 255], alpha };
}

/** WCAG 2.2 relative luminance of 0–255 sRGB channels. */
function luminance([r = 0, g = 0, b = 0]: readonly number[]): number {
  const linear = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * WCAG contrast ratio of `text` over an opaque `back`, 1 (same colour) to 21 (black on white).
 * See-through text (#RRGGBBAA) is first blended over the background, as it is drawn.
 */
export function contrastRatio(text: string, back: string): number {
  const fore = channels(text);
  const under = channels(back).rgb;
  const seen = fore.rgb.map((c, i) => fore.alpha * c + (1 - fore.alpha) * (under[i] ?? 0));
  const [hi, lo] = [luminance(seen), luminance(under)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/**
 * The highlight colour as it reaches a plate: never when the spoken word has its own pill (box,
 * marker) and emphasis words have their own colour; else as the spoken or emphasis colour.
 */
function plateHighlight(design: Design): string | undefined {
  const { highlight } = design;
  const pilled = highlight.kind === 'box' || highlight.kind === 'marker';
  return pilled && design.emphasisColor !== undefined ? undefined : design.highlightColor;
}

/** Every text colour a box treatment draws on its plate. */
function platePairs(design: Design): Pair[] {
  const { treatment, highlight } = design;
  if (treatment.kind !== 'box') return [];
  const texts: [string, string | undefined][] = [
    ['color', design.textColor],
    ['highlightColor', plateHighlight(design)],
    ['emphasisColor', design.emphasisColor],
    ['translation.color', design.translation?.color],
    ['highlight.upcomingColor', highlight.kind === 'karaoke' ? highlight.upcomingColor : undefined],
  ];
  return texts.flatMap(([field, text]) =>
    text === undefined ? [] : [{ field, text, under: 'plate' as const, back: treatment.color }],
  );
}

/** The highlight colour on a box highlight's or keyword pill's pill, or on a marker's bar. */
function pillPairs(design: Design): Pair[] {
  const { highlight } = design;
  const pill =
    highlight.kind === 'box' ||
    highlight.kind === 'marker' ||
    (highlight.kind === 'keyword' && highlight.style === 'pill')
      ? highlight.color
      : undefined;
  if (pill === undefined) return [];
  return [{ field: 'highlightColor', text: design.highlightColor, under: 'pill', back: pill }];
}

/** Every preset's text on its plate or pill: fails below 4.5 : 1, naming each pair. */
export function contrastCheck(captions: PresetSet): CheckResult {
  const low: string[] = [];
  let pairs = 0;
  for (const [id, { design }] of captions.presets) {
    for (const pair of [...platePairs(design), ...pillPairs(design)]) {
      pairs += 1;
      const ratio = contrastRatio(pair.text, pair.back);
      if (ratio < MIN_CONTRAST)
        low.push(
          `${id}: ${pair.field} ${pair.text} on ${pair.under} ${pair.back} is ${ratio.toFixed(2)}:1`,
        );
    }
  }
  const detail =
    low.length === 0
      ? `${String(pairs)} text-on-plate/pill pairs reach ${String(MIN_CONTRAST)}:1`
      : `below ${String(MIN_CONTRAST)}:1: ${low.join('; ')}`;
  return verdict('caption contrast', { pass: low.length === 0, detail });
}

/** One caption font file and its measured line metrics (undefined: unreadable). */
export interface FontExtent {
  readonly font: string;
  readonly metrics: LineMetrics | undefined;
}

const MAX_EXTENT_EM = CAPTION_FONT_BOUND_EM.ascent + CAPTION_FONT_BOUND_EM.descent;
const EPSILON = 1e-9;

/** Why one font breaks the band's bound; undefined when it fits. */
function extentProblem({ font, metrics }: FontExtent): string | undefined {
  if (metrics === undefined) return `${font}: no hhea/head metrics could be read`;
  const { ascentEm, descentEm } = metrics;
  const bound = CAPTION_FONT_BOUND_EM.ascent;
  if (ascentEm > bound + EPSILON)
    return `${font} has a ${ascentEm.toFixed(2)} em ascender, above the caption band's ${String(bound)} em`;
  const extent = ascentEm + descentEm;
  if (extent <= MAX_EXTENT_EM + EPSILON) return undefined;
  const measured = `${extent.toFixed(2)} em tall (hhea ascender + descender)`;
  return `${font} is ${measured}, above the caption band's ${String(MAX_EXTENT_EM)} em`;
}

/**
 * Fails any caption font whose ascender or whole line is taller than the band's bound, or whose
 * metrics cannot be read. The descender alone is not bounded: the engine measures descent from
 * glyph bounds, well under hhea's (Anton: 0.125 em against 0.329).
 */
export function fontExtentCheck(fonts: readonly FontExtent[]): CheckResult {
  const problems = fonts.flatMap((entry) => extentProblem(entry) ?? []);
  const sizes = fonts.map(({ font, metrics }) => {
    const extent = metrics === undefined ? '?' : (metrics.ascentEm + metrics.descentEm).toFixed(2);
    return `${font} ${extent} em`;
  });
  const detail =
    problems.length === 0
      ? `within ${String(MAX_EXTENT_EM)} em: ${sizes.join(', ')}`
      : problems.join('; ');
  return verdict('caption fonts', { pass: problems.length === 0, detail });
}

/** The base font and every preset's font override named in captions.json, measured. */
export function captionFontExtents(styleDir: string): FontExtent[] {
  const json = JSON.parse(readFileSync(join(styleDir, 'captions.json'), 'utf8')) as {
    font?: unknown;
    presets?: Record<string, { font?: unknown }>;
  };
  const named = [json.font, ...Object.values(json.presets ?? {}).map((preset) => preset.font)];
  const fonts = [...new Set(named.filter((font): font is string => typeof font === 'string'))];
  return fonts.map((font) => {
    try {
      return { font, metrics: readLineMetrics(readFileSync(join(styleDir, font))) };
    } catch {
      return { font, metrics: undefined };
    }
  });
}
