import { isObject, objectsIn, stringField, type JsonObject } from './lottie-json.js';
import { graphemes } from './scripts.js';

/**
 * Picks a font file for every font a filled Lottie names. The Lottie player has no font
 * fallback, so a slot whose text is Devanagari (or only emoji) is switched to the bundled
 * font for that script; otherwise the style's own font file is used, else bundled Noto Sans.
 */
type CueFontRole = 'latin' | 'devanagari' | 'emoji';

export type CueFontSource =
  | { readonly from: 'style'; readonly name: string }
  | { readonly from: 'bundled'; readonly role: CueFontRole };

export interface CueFontPlan {
  readonly lottie: unknown;
  /** fName → where its bytes come from. */
  readonly fonts: Readonly<Record<string, CueFontSource>>;
}

const DEVANAGARI = /\p{Script=Devanagari}/u;
const EMOJI = /\p{Extended_Pictographic}/u;
const IGNORABLE = /^\s+$/u;

function roleFor(text: string): CueFontRole | undefined {
  if (DEVANAGARI.test(text)) return 'devanagari';
  const visible = graphemes(text).filter((g) => !IGNORABLE.test(g));
  if (visible.length > 0 && visible.every((g) => EMOJI.test(g))) return 'emoji';
  return undefined;
}

function textLayers(root: JsonObject): JsonObject[] {
  const precomps = objectsIn(root.assets).map((asset) => objectsIn(asset.layers));
  const layers = [objectsIn(root.layers), ...precomps].flat();
  return layers.filter((layer) => stringField(layer, 'nm')?.startsWith('slot:') === true);
}

function documents(layer: JsonObject): JsonObject[] {
  const document = isObject(layer.t) && isObject(layer.t.d) ? layer.t.d : undefined;
  return objectsIn(document?.k).flatMap((keyframe) => (isObject(keyframe.s) ? [keyframe.s] : []));
}

function fontList(root: JsonObject): JsonObject[] {
  if (!isObject(root.fonts)) root.fonts = { list: [] };
  const fonts = root.fonts as JsonObject;
  if (!Array.isArray(fonts.list)) fonts.list = [];
  return fonts.list as JsonObject[];
}

/**
 * Skottie matches a Lottie font by `fFamily` + `fStyle` against the names stored inside the
 * font file, so these must be the bundled files' real names. A made-up family matches
 * nothing and Skottie falls back to the template's font, drawing tofu boxes for Devanagari.
 */
const BUNDLED_FACE: Readonly<Record<CueFontRole, { fFamily: string; fStyle: string }>> = {
  latin: { fFamily: 'Noto Sans', fStyle: 'Bold' },
  devanagari: { fFamily: 'Noto Sans Devanagari', fStyle: 'Bold' },
  emoji: { fFamily: 'Noto Emoji', fStyle: 'Regular' },
};

function retarget(root: JsonObject): CueFontRole[] {
  const used = new Set<CueFontRole>();
  for (const style of textLayers(root).flatMap(documents)) {
    const role = roleFor(stringField(style, 't') ?? '');
    if (role === undefined) continue;
    style.f = `reelsmith-${role}`;
    used.add(role);
  }
  const list = fontList(root);
  for (const role of used) {
    list.push({ fName: `reelsmith-${role}`, ...BUNDLED_FACE[role] });
  }
  return [...used];
}

/** Returns a copy of `lottie` with retargeted slot fonts, and a source for every fName. */
export function planCueFonts(lottie: unknown, styleFonts: ReadonlySet<string>): CueFontPlan {
  const copy = structuredClone(lottie);
  if (!isObject(copy)) return { lottie: copy, fonts: {} };
  retarget(copy);
  const fonts: Record<string, CueFontSource> = {};
  for (const font of fontList(copy)) {
    const name = stringField(font, 'fName');
    if (name === undefined) continue;
    const role = /^reelsmith-(latin|devanagari|emoji)$/.exec(name)?.[1] as CueFontRole | undefined;
    if (role !== undefined) fonts[name] = { from: 'bundled', role };
    else if (styleFonts.has(name)) fonts[name] = { from: 'style', name };
    else fonts[name] = { from: 'bundled', role: 'latin' };
  }
  return { lottie: copy, fonts };
}
