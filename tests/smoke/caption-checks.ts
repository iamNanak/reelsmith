// Caption rules style:check adds on top of render's own captions.json checks:
// - text that can sit on a plate or pill must reach WCAG contrast 4.5 : 1 against it;
// - the caption font's line (hhea ascender + |descender|) must fit the caption band's 1.8 em.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CAPTION_FONT_EXTENT_EM, readLineExtent, type StyleFiles } from '@reelsmith/render';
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

/** WCAG 2 relative luminance of '#RRGGBB' (any alpha digits are ignored). */
function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  const channel = (shift: number) => {
    const c = ((value >> shift) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

/** WCAG contrast ratio, 1 (same colour) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Every text colour a box treatment draws on its plate. */
function platePairs(design: Design): Pair[] {
  const { treatment, highlight } = design;
  if (treatment.kind !== 'box') return [];
  const texts: [string, string | undefined][] = [
    ['color', design.textColor],
    ['highlightColor', design.highlightColor],
    ['emphasisColor', design.emphasisColor],
    ['highlight.upcomingColor', highlight.kind === 'karaoke' ? highlight.upcomingColor : undefined],
  ];
  return texts.flatMap(([field, text]) =>
    text === undefined ? [] : [{ field, text, under: 'plate' as const, back: treatment.color }],
  );
}

/** The highlight colour on a box highlight's or keyword pill's pill. */
function pillPairs(design: Design): Pair[] {
  const { highlight } = design;
  const pill =
    highlight.kind === 'box' || (highlight.kind === 'keyword' && highlight.style === 'pill')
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

/** One caption font file and its measured line height in em (undefined: unreadable). */
export interface FontExtent {
  readonly font: string;
  readonly extentEm: number | undefined;
}

/** Fails any caption font taller than the band's bound, or one whose metrics cannot be read. */
export function fontExtentCheck(fonts: readonly FontExtent[]): CheckResult {
  const bound = CAPTION_FONT_EXTENT_EM;
  const problems = fonts.flatMap(({ font, extentEm }) => {
    if (extentEm === undefined) return [`${font}: no hhea/head metrics could be read`];
    if (extentEm <= bound + 1e-9) return [];
    const measured = `${extentEm.toFixed(2)} em tall (hhea ascender + descender)`;
    return [`${font} is ${measured}, above the caption band's ${String(bound)} em`];
  });
  const sizes = fonts.map(({ font, extentEm }) => `${font} ${extentEm?.toFixed(2) ?? '?'} em`);
  const detail =
    problems.length === 0 ? `within ${String(bound)} em: ${sizes.join(', ')}` : problems.join('; ');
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
      return { font, extentEm: readLineExtent(readFileSync(join(styleDir, font))) };
    } catch {
      return { font, extentEm: undefined };
    }
  });
}
