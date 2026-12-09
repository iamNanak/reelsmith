import {
  formatSrt,
  formatVtt,
  subtitlesFor,
  translationSubtitlesFor,
  type SubtitleCue,
} from '@reelsmith/render';
import { ok } from '@reelsmith/schema';
import type {
  SubtitleFile,
  SubtitleFormat,
  SubtitleMaker,
} from '../../ports/subtitle-maker.port.js';

const FORMATTERS: Record<SubtitleFormat, (cues: readonly SubtitleCue[]) => string> = {
  srt: formatSrt,
  vtt: formatVtt,
};

function filesOf(
  formats: readonly SubtitleFormat[],
  cues: readonly SubtitleCue[],
  lang?: string,
): SubtitleFile[] {
  return formats.map((format) => ({
    format,
    text: FORMATTERS[format](cues),
    ...(lang === undefined ? {} : { lang }),
  }));
}

/** SubtitleMaker on render's `subtitlesFor`/`translationSubtitlesFor` and the SRT/VTT formatters. */
export function createRenderSubtitleMaker(): SubtitleMaker {
  return {
    make: ({ formats, translation, ...req }) => {
      const cues = subtitlesFor(req);
      if (!cues.ok) return cues;
      const spoken = filesOf(formats, cues.value);
      if (translation !== true) return ok({ files: spoken, warnings: [] });
      const translated = translationSubtitlesFor(req);
      if (!translated.ok) return translated;
      const { lang, warnings } = translated.value;
      const files = [...spoken, ...filesOf(formats, translated.value.cues, lang)];
      return ok({ files, warnings: [...warnings] });
    },
  };
}
