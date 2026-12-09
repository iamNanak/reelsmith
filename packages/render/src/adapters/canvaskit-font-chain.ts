import type { Typeface, TypefaceFontProvider } from 'canvaskit-wasm';
import { nearestWeight } from '../domain/font-catalog.js';
import type { BundledFont, FontFace } from '../ports/font-provider.port.js';
import { toArrayBuffer, type CkStage } from './canvaskit-runtime.adapter.js';

/**
 * Which font files caption text is shaped with: the bundled Noto chain (Latin → Devanagari →
 * emoji), every named style and library face under its own family, and a chain per caption
 * font (the style's caption font, or the translation's own font) with that face first. Never
 * system fonts.
 */
const FAMILIES = ['RS Latin', 'RS Devanagari', 'RS Emoji'];
/** The bundled fallback chain, for other text painters that share this font provider. */
export const BUNDLED_FAMILIES: readonly string[] = FAMILIES;
const FAMILY_OF = { latin: 'RS Latin', devanagari: 'RS Devanagari', emoji: 'RS Emoji' } as const;

export interface FontMatch {
  readonly family: string;
  readonly weight: number;
}

/** A family chain to shape with, in one provider. */
export interface Fonts {
  readonly provider: TypefaceFontProvider;
  readonly families: readonly string[];
  /** The first face's weight; absent for the bundled chain (each family has one face). */
  readonly weight?: number;
}

/** Registers each named face under its family and returns how to match a request to them. */
export function registerFaces(provider: TypefaceFontProvider, faces: readonly FontFace[]) {
  const families = new Map<string, { family: string; weights: number[] }>();
  for (const face of faces) {
    provider.registerFont(toArrayBuffer(face.bytes), face.family);
    const key = face.family.toLowerCase();
    const known = families.get(key) ?? { family: face.family, weights: [] };
    families.set(key, { family: known.family, weights: [...known.weights, face.weight] });
  }
  const match = (family: string, weight: number): FontMatch => {
    const known = families.get(family.toLowerCase());
    if (known === undefined) return { family, weight };
    return { family: known.family, weight: nearestWeight(known.weights, weight) };
  };
  return { match, has: (family: string) => families.has(family.toLowerCase()) };
}

/** The bundled fonts under BUNDLED_FAMILIES, plus the typefaces used to check glyph coverage. */
export function registerBundled(stage: CkStage, fonts: readonly BundledFont[]) {
  const provider = stage.ck.TypefaceFontProvider.Make();
  const typefaces: Typeface[] = [];
  for (const font of fonts) {
    provider.registerFont(toArrayBuffer(font.bytes), FAMILY_OF[font.role]);
    const face = stage.ck.Typeface.MakeTypefaceFromData(toArrayBuffer(font.bytes));
    if (face !== null) typefaces.push(face);
  }
  return { provider, typefaces };
}

export type Registered = ReturnType<typeof registerBundled> & {
  readonly named: ReturnType<typeof registerFaces>;
  /** The bundled Latin file: the metrics source of a chain without a face of its own. */
  readonly latinBytes: Uint8Array | undefined;
};

/** A chain with `face` first, and that face's own typeface for coverage checks (if readable). */
export interface FaceChain {
  readonly fonts: Fonts;
  readonly typeface: Typeface | undefined;
}

/**
 * `face` first (found through the same family lookup as every named face, registered under its
 * own name if the lookup lacks it), then the bundled Noto chain; just the bundled chain without
 * a face.
 */
export function faceChain(stage: CkStage, base: Registered, face: FontFace | undefined): FaceChain {
  if (face === undefined) {
    return { fonts: { provider: base.provider, families: FAMILIES }, typeface: undefined };
  }
  const typeface = stage.ck.Typeface.MakeTypefaceFromData(toArrayBuffer(face.bytes)) ?? undefined;
  if (!base.named.has(face.family)) {
    // Not among the named faces: its own family with one face, so no weight to pick.
    base.provider.registerFont(toArrayBuffer(face.bytes), face.family);
    return { fonts: { provider: base.provider, families: [face.family, ...FAMILIES] }, typeface };
  }
  const resolved = base.named.match(face.family, face.weight);
  const families = [resolved.family, ...FAMILIES];
  return { fonts: { provider: base.provider, families, weight: resolved.weight }, typeface };
}
