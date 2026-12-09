import type { StyleInfo } from '../../ports/catalog.port.js';

/**
 * How agents write bilingual captions (a translated second line under each caption page). The
 * user's agent writes the translation; Reelsmith only lays it out and draws it.
 */
export const BILINGUAL_RULE =
  'Bilingual captions (a translated second line under each caption page): only when the user asks for them. Write the translation yourself into captions.translation: { lang, segments: [{ startWord, endWord, text }] }, one segment per phrase or short sentence, covering every kept word, no two sharing a word, about as many characters per line as list_assets gives for the preset\'s "second line" (a preset without one cannot draw it). Arabic and Hebrew are not supported yet. For Hinglish the transcript may be in Latin or Devanagari letters: keep the user\'s script. show: false keeps the translation for the subtitle file only (nothing drawn): after the render, call export_subtitles with translation: true to write take1.<lang>.srt next to take1.srt.';

/** The bilingual rule for the edit_reel prompt, with the style's default preset's line length. */
export function bilingualPromptLine(style: StyleInfo): string {
  const preset = style.captionPresets.find((p) => p.isDefault);
  const room =
    preset?.translation === undefined
      ? `the default preset of ${style.id} has no second line, so pick a preset that has one (list_assets)`
      : `about ${String(preset.translation.charsPerLine)} characters per line, up to ${String(preset.translation.maxLines)} lines, with the default preset`;
  return `Bilingual captions: only when I ask for a translated second line. Then write it yourself in captions.translation, one segment per phrase or short sentence covering every kept word, ${room}. Arabic and Hebrew are not supported yet; for Hinglish keep my script; show: false keeps it for the subtitle file only (after the render, export_subtitles with translation: true writes it).`;
}
