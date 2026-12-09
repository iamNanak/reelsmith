import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { CaptionLook } from '../domain/caption-paint.js';
import type { FontFace } from '../ports/font-provider.port.js';
import { styleFaces } from './font-faces.js';
import type { FontFiles } from './render-setup.js';

/**
 * The style fonts the caption painter tries first: the caption font (captions.json `font`) for
 * the main lines, and the translation's own font (its block's `font`) for the second line.
 * Each is read from the style's `fonts/` files; absent means the bundled chain (and, for the
 * translation, the caption chain).
 */
export interface CaptionFonts {
  readonly captionFont?: FontFace;
  readonly translationFont?: FontFace;
}

/** The caption file under the family name inside it, as `loadFontFaces` registers it. */
function captionFace(fileName: string, bytes: Uint8Array): FontFace {
  const [face] = styleFaces(new Map([[fileName, bytes]]));
  return face ?? { family: `RS Caption ${fileName}`, weight: 400, bytes };
}

function styleFont(
  files: FontFiles,
  font: { readonly fileName: string | undefined; readonly role: string },
): Result<FontFace | undefined, EngineError> {
  const { fileName, role } = font;
  if (fileName === undefined) return ok(undefined);
  const bytes = files.style.get(fileName);
  if (bytes !== undefined) return ok(captionFace(fileName, bytes));
  return err(engineError('FONT_MISSING', `The ${role} font ${fileName} could not be read.`));
}

export function captionFonts(
  files: FontFiles,
  look: CaptionLook,
): Result<CaptionFonts, EngineError> {
  const caption = styleFont(files, { fileName: look.fontFamily, role: 'caption' });
  if (!caption.ok) return caption;
  const translation = styleFont(files, {
    fileName: look.translation?.fontFamily,
    role: 'translation',
  });
  if (!translation.ok) return translation;
  return ok({
    ...(caption.value === undefined ? {} : { captionFont: caption.value }),
    ...(translation.value === undefined ? {} : { translationFont: translation.value }),
  });
}
