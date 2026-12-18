import type { NumberMetrics, PlacedHookHeader } from '../domain/hook-header-frame.js';
import { readCapHeight, readLineMetrics, readSfntFace } from '../domain/sfnt-face.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { EmojiImages } from '../ports/emoji-frames.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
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
 * switch (lottie-fonts.ts), else the bundled Latin face. Digits and ₹/$ are Latin, so a
 * Devanagari hook's number still uses the Latin face.
 */
function numberFile(fonts: Readonly<Record<string, Uint8Array>>, files: FontFiles) {
  const own = Object.entries(fonts).find(([name]) => !name.startsWith('reelsmith-'));
  if (own !== undefined) return { name: own[0], bytes: own[1] };
  const bytes = fonts[LATIN_NAME] ?? files.bundled.find((font) => font.role === 'latin')?.bytes;
  return { name: LATIN_NAME, bytes: bytes ?? new Uint8Array() };
}

function metricsOf(bytes: Uint8Array): NumberMetrics | undefined {
  const lines = readLineMetrics(bytes);
  const capHeightEm = readCapHeight(bytes);
  if (lines === undefined || capHeightEm === undefined) return undefined;
  return { ascentEm: lines.ascentEm, capHeightEm };
}

/**
 * The number's font: measured with the exact file (as cue text is), drawn under the family
 * named inside that file, which the painter registers for style and library fonts. An
 * unreadable file is drawn in the bundled Latin face, as the painter would fall back anyway.
 */
export function hookNumberFont(
  painter: Pick<LayerPainter, 'measureCueText'>,
  fonts: Readonly<Record<string, Uint8Array>>,
  files: FontFiles,
): HookNumberFont {
  const file = numberFile(fonts, files);
  const face = readSfntFace(file.bytes);
  const metrics = metricsOf(file.bytes);
  return {
    font: face === undefined ? BUNDLED_LATIN : { family: face.family, weight: face.weight },
    measure: (text, fontPx) => painter.measureCueText({ text, sizePx: fontPx, font: file }),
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
