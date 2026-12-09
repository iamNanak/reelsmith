import type { CaptionDesign } from '../domain/caption-paint.js';
import type { CaptionPresetSet } from '../domain/caption-presets.js';

/**
 * The one caption design a render uses: the asked-for preset of the style's set, else the
 * set's default; `fallback` when the style has no captions.json. An unknown preset id gives
 * the default, never an error (plan checks report it).
 */
export function resolveCaptionDesign(
  set: CaptionPresetSet | undefined,
  fallback: CaptionDesign,
  choice: { readonly preset?: string },
): CaptionDesign {
  if (set === undefined) return fallback;
  const asked = choice.preset === undefined ? undefined : set.presets.get(choice.preset);
  return (asked ?? set.presets.get(set.defaultId))?.design ?? fallback;
}
