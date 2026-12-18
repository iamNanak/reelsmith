import type { NumberMetrics, PlacedHookHeader } from '../domain/hook-header-frame.js';
import { readCapHeight, readLineMetrics, readSfntFace } from '../domain/sfnt-face.js';
import type { DisplayTextMeasurer, ImageSource } from '../ports/display-list-painter.port.js';
import type { EmojiImages } from '../ports/emoji-frames.port.js';
import type { ThemeFont } from '../ports/visual-frames.port.js';
import type { FontFiles } from './cue-fonts.js';
import type { PassHookHeader } from './frame-pass-types.js';
import type { TextMeasure } from './hook-scene.js';
import type { HookHeaderDraw } from './passes/hook-header-pass.js';
import type { PreparedCue } from './prepare-cues.js';

/**
 * What the hook card's header (motion item #13) needs beyond its placement: the number's font,
 * measured exactly as it will be drawn, and the picture's pixels.
 */
export interface HookNumberFont {
  readonly font: ThemeFont;
  readonly measure: TextMeasure;
  readonly metrics?: NumberMetrics;
}

/** The fallback chain's Latin face (canvaskit-font-chain.ts), registered under this family. */
const BUNDLED_LATIN = { family: 'RS Latin', weight: 700 } as const;
const LATIN_NAME = 'reelsmith-latin';

/**
 * The hook's own Latin font: the first font its Lottie names that is not a bundled script
 * switch (lottie-fonts.ts), else the bundled Latin face, so a Devanagari hook's number is set in
 * a Latin face too. Characters that face lacks (₹ in some display fonts, a Devanagari suffix such
 * as "लाख") come from the painter's fallback fonts, in drawing and in measuring alike.
 */
function numberFile(fonts: Readonly<Record<string, Uint8Array>>, files: FontFiles): Uint8Array {
  const own = Object.entries(fonts).find(([name]) => !name.startsWith('reelsmith-'));
  if (own !== undefined) return own[1];
  const bytes = fonts[LATIN_NAME] ?? files.bundled.find((font) => font.role === 'latin')?.bytes;
  return bytes ?? new Uint8Array();
}

function metricsOf(bytes: Uint8Array): NumberMetrics | undefined {
  const lines = readLineMetrics(bytes);
  const capHeightEm = readCapHeight(bytes);
  if (lines === undefined || capHeightEm === undefined) return undefined;
  return { ascentEm: lines.ascentEm, capHeightEm };
}

/**
 * The number's font: the family named inside the hook's font file (the painter registers style
 * and library fonts under it), measured through the painter's own display-text path, fallback
 * fonts included, so the plate and the too-wide check match what is drawn. An unreadable file
 * is drawn in the bundled Latin face, as the painter would fall back anyway. The file's own
 * metrics centre the digits on the plate.
 */
export function hookNumberFont(
  painter: DisplayTextMeasurer,
  fonts: Readonly<Record<string, Uint8Array>>,
  files: FontFiles,
): HookNumberFont {
  const bytes = numberFile(fonts, files);
  const face = readSfntFace(bytes);
  const metrics = metricsOf(bytes);
  const font = face === undefined ? BUNDLED_LATIN : { family: face.family, weight: face.weight };
  return {
    font,
    measure: (text, fontPx) => painter.measureDisplayText(text, { ...font, sizePx: fontPx }),
    ...(metrics === undefined ? {} : { metrics }),
  };
}

/** The header to draw for the hook cue; undefined without a hook or a placed header. */
export function hookHeaderDraw(
  cue: PreparedCue,
  header: PlacedHookHeader | undefined,
  number: HookNumberFont,
): HookHeaderDraw | undefined {
  const { hook, schedule } = cue;
  if (hook === undefined || header === undefined) return undefined;
  const { visibleFromMs, visibleToMs } = schedule;
  return { header, cue: hook, visibleFromMs, visibleToMs, ...number };
}

const NO_IMAGES: ImageSource = { image: () => undefined };

/**
 * The header with its picture's source: an emoji from the emoji pack (loaded by its code), a
 * file through the render's images. A picture neither has is reported by the pass when drawn.
 */
export async function hookHeaderPart(
  deps: { readonly images?: ImageSource; readonly emojiImages?: EmojiImages },
  hook: HookHeaderDraw | undefined,
): Promise<{ hookHeader?: PassHookHeader }> {
  if (hook === undefined) return {};
  const { image } = hook.cue;
  if (image?.kind !== 'emoji') return { hookHeader: { hook, images: deps.images ?? NO_IMAGES } };
  const loaded = await deps.emojiImages?.load([image.code]);
  return { hookHeader: { hook, images: loaded?.images ?? NO_IMAGES } };
}
